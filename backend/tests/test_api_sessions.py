import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from threading import Event
from unittest.mock import patch

from fastapi.testclient import TestClient

from src.controllers.api import app


SESSION_BODY = {
    "titulo": "Tema de teste",
    "opcoes": [
        {"codigo": "A", "descricao": "Primeira opção"},
        {"codigo": "B", "descricao": "Segunda opção"},
        {"codigo": "C", "descricao": "Terceira opção"},
    ],
    "duracao_minutos": 10,
}
CPF = "52998224725"


class TestesRotasSessao(unittest.TestCase):
    def setUp(self):
        self.declare = patch("src.controllers.api.declare_voting_exchange")
        self.declare.start()
        self.addCleanup(self.declare.stop)
        self.client_context = TestClient(app)
        self.client = self.client_context.__enter__()
        self.addCleanup(self.client_context.__exit__, None, None, None)
        self.addCleanup(self._stop_consumer)

    def _stop_consumer(self):
        from src.services.broker import stop_scoreboard_consumer
        stop_scoreboard_consumer()

    def create(self, **overrides):
        body = {**SESSION_BODY, **overrides}
        return self.client.post("/sessoes", json=body)

    def test_no_initial_session_and_create_returns_full_snapshot(self):
        self.assertEqual(self.client.get("/sessoes/atual").status_code, 404)
        response = self.create()
        self.assertEqual(response.status_code, 201)
        data = response.json()
        self.assertEqual(data["titulo"], SESSION_BODY["titulo"])
        self.assertEqual(data["estado"], "em_andamento")
        self.assertEqual(
            data["opcoes"],
            [{"codigo": code, "descricao": desc, "votos": 0}
             for code, desc in (("A", "Primeira opção"), ("B", "Segunda opção"),
                                ("C", "Terceira opção"))],
        )
        for key in ("inicio", "fim", "atualizado_em", "hora_servidor"):
            self.assertTrue(data[key].endswith("+00:00"))
        current = self.client.get("/sessoes/atual").json()
        self.assertEqual(current["id"], data["id"])
        self.assertEqual(current["opcoes"], data["opcoes"])

    def test_sse_stream_starts_with_current_snapshot(self):
        session = self.create().json()
        with self.client.stream("GET", "/sessoes/atual/eventos") as response:
            self.assertEqual(response.status_code, 200)
            self.assertIn("text/event-stream", response.headers["content-type"])
            lines = iter(response.iter_lines())
            self.assertEqual(next(lines), "event: snapshot")
            data = next(lines)
            self.assertIn(session["id"], data)
            self.assertIn('"votos": 0', data)

    def test_invalid_session_payloads_are_rejected(self):
        invalid = [
            {**SESSION_BODY, "opcoes": SESSION_BODY["opcoes"][:2]},
            {**SESSION_BODY, "opcoes": [SESSION_BODY["opcoes"][0]] * 3},
            {**SESSION_BODY, "opcoes": [{**SESSION_BODY["opcoes"][0], "codigo": "Z"},
                                       *SESSION_BODY["opcoes"][1:]]},
            {**SESSION_BODY, "duracao_minutos": 1.5},
            {**SESSION_BODY, "duracao_minutos": 0},
            {**SESSION_BODY, "duracao_minutos": 43_201},
            {**SESSION_BODY, "opcoes": [
                {"codigo": "A", "descricao": "Apoio técnico"},
                {"codigo": "B", "descricao": "APOIO   TÉCNICO"},
                {"codigo": "C", "descricao": "Outra opção"},
            ]},
            {**SESSION_BODY, "extra": True},
        ]
        for body in invalid:
            with self.subTest(body=body):
                self.assertEqual(self.client.post("/sessoes", json=body).status_code, 422)
        self.assertEqual(self.client.get("/sessoes/atual").status_code, 404)

    def test_creation_replaces_session_and_old_id_no_longer_accepts_votes(self):
        first = self.create().json()
        second = self.create(titulo="Sessão substituta").json()
        self.assertNotEqual(first["id"], second["id"])
        self.assertEqual(self.client.get("/sessoes/atual").json()["id"], second["id"])
        with patch("src.controllers.api.publish_scoreboard_update") as publish:
            response = self.client.post(
                f"/sessoes/{first['id']}/votos",
                json={"eleitor_id": CPF, "opcao": "A"},
            )
        self.assertEqual(response.status_code, 404)
        publish.assert_not_called()

    def test_snapshot_updates_score_without_exposing_voter_identifiers(self):
        session = self.create().json()
        with patch("src.controllers.api.publish_scoreboard_update"):
            response = self.client.post(
                f"/sessoes/{session['id']}/votos",
                json={"eleitor_id": CPF, "opcao": "B"},
            )
        self.assertEqual(response.status_code, 201)
        snapshot = self.client.get("/sessoes/atual").json()
        self.assertEqual([option["votos"] for option in snapshot["opcoes"]], [0, 1, 0])
        self.assertNotIn(CPF, str(snapshot))
        self.assertNotIn("eleitores", snapshot)
        self.assertGreaterEqual(snapshot["atualizado_em"], session["atualizado_em"])

    def test_expired_session_snapshot_and_vote_deadline(self):
        session = self.create(duracao_minutos=1).json()
        app.state.sessoes[session["id"]]._fim = (
            datetime.now(timezone.utc) - timedelta(seconds=2)
        )
        snapshot = self.client.get("/sessoes/atual").json()
        self.assertEqual(snapshot["estado"], "encerrada")
        with patch("src.controllers.api.publish_scoreboard_update") as publish:
            response = self.client.post(
                f"/sessoes/{session['id']}/votos",
                json={"eleitor_id": CPF, "opcao": "A"},
            )
        self.assertEqual(response.status_code, 403)
        publish.assert_not_called()

    def test_replacement_waits_for_vote_to_finish_and_never_accepts_old_id_afterward(self):
        session = self.create().json()
        entered_vote = Event()
        continue_vote = Event()
        from src.voting import SessaoVotacao
        original_register = SessaoVotacao.registrar_voto

        def paused_register(instance, voter, option):
            entered_vote.set()
            self.assertTrue(continue_vote.wait(timeout=3))
            return original_register(instance, voter, option)

        def vote():
            return self.client.post(
                f"/sessoes/{session['id']}/votos",
                json={"eleitor_id": CPF, "opcao": "A"},
            )

        def replace():
            return self.create(titulo="Depois do voto")

        with patch.object(SessaoVotacao, "registrar_voto", paused_register), \
                patch("src.controllers.api.publish_scoreboard_update"):
            with ThreadPoolExecutor(max_workers=2) as pool:
                voting = pool.submit(vote)
                self.assertTrue(entered_vote.wait(timeout=3))
                replacement = pool.submit(replace)
                continue_vote.set()
                self.assertEqual(voting.result(timeout=3).status_code, 201)
                self.assertEqual(replacement.result(timeout=3).status_code, 201)
        self.assertNotEqual(self.client.get("/sessoes/atual").json()["id"], session["id"])


if __name__ == "__main__":
    unittest.main()
