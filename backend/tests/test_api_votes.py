import unittest
from contextlib import ExitStack
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from threading import Barrier
from unittest.mock import patch

from fastapi.testclient import TestClient

from src.controllers.api import app
from src.services.broker import PublicacaoFalhou
from src.voting import VotingSession

CPF_ANA = "52998224725"

class VoteEndpointTests(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        stack.enter_context(patch("src.controllers.api.declare_voting_exchange"))
        self.client = stack.enter_context(TestClient(app))
        inicio = datetime.now(timezone.utc) - timedelta(minutes=1)
        self.sessao = VotingSession(["A", "B"], inicio,
                                    inicio + timedelta(minutes=10), "teste")
        app.state.sessoes[self.sessao.id] = self.sessao
        app.state.metadados[self.sessao.id] = {
            "titulo": "Teste",
            "descricoes": {"A": "Opção A", "B": "Opção B"},
            "atualizado_em": inicio,
        }
        self.url = "/sessoes/teste/votos"

    def test_entradas_invalidas_e_sessao_inexistente(self):
        anterior = self.sessao.obter_dados()
        corpos_invalidos = (
            {},
            {"eleitor_id": CPF_ANA},
            {"opcao": "A"},
            {"eleitor_id": 123, "opcao": "A"},
            {"eleitor_id": CPF_ANA, "opcao": "A", "extra": True},
        )
        for corpo in corpos_invalidos:
            with self.subTest(corpo=corpo):
                resposta = self.client.post(self.url, json=corpo)
                self.assertEqual(resposta.status_code, 422)
        resposta = self.client.post(
            self.url, content="{", headers={"content-type": "application/json"}
        )
        self.assertEqual(resposta.status_code, 422)
        resposta = self.client.post(
            "/sessoes/ausente/votos", json={"eleitor_id": CPF_ANA, "opcao": "A"}
        )
        self.assertEqual(resposta.status_code, 404)
        self.assertEqual(resposta.json()["detail"]["codigo"], "sessao_inexistente")
        self.assertEqual(self.sessao.obter_dados(), anterior)
        self.assertEqual(self.sessao.eleitores, set())
        self.assertEqual(self.sessao.placar, {"A": 0, "B": 0})

    def test_falha_de_publicacao_preserva_voto_e_retorna_aviso(self):
        with self.assertLogs("src.controllers.api") as logs, patch(
            "src.controllers.api.publish_scoreboard_update",
            side_effect=PublicacaoFalhou("broker indisponível"),
        ):
            response = self.client.post(
                self.url, json={"eleitor_id": CPF_ANA, "opcao": "A"}
            )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(len(logs.output), 1)
        self.assertIn('operacao=voto resultado=aceito sessao_id="teste"', logs.output[0])
        self.assertNotIn(CPF_ANA, logs.output[0])
        self.assertEqual(
            response.json()["aviso"],
            "Voto registrado, mas a atualização da apuração não pôde ser publicada.",
        )
        self.assertEqual(self.sessao.eleitores, {CPF_ANA})
        self.assertEqual(self.sessao.placar, {"A": 1, "B": 0})

    def test_voto_expirado_nao_altera_estado_nem_publica_evento(self):
        self.sessao._fim = datetime.now(timezone.utc) - timedelta(seconds=1)

        with patch("src.controllers.api.publish_scoreboard_update") as publicar:
            response = self.client.post(
                self.url, json={"eleitor_id": CPF_ANA, "opcao": "A"}
            )

        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["detail"]["codigo"], "fora_do_prazo")
        self.assertEqual(self.sessao.eleitores, set())
        self.assertEqual(self.sessao.placar, {"A": 0, "B": 0})
        publicar.assert_not_called()

    def test_cpf_invalido_retorna_422_sem_voto_publicacao_log_ou_eco(self):
        invalidos = (
            "11111111111",
            "52998224724",
            "529.982.247-2",
            "５２９９８２２４７２５",
        )
        for cpf in invalidos:
            with self.subTest(cpf=cpf), self.assertLogs("src.controllers.api") as logs, \
                    patch("src.controllers.api.publish_scoreboard_update") as publish:
                response = self.client.post(
                    self.url, json={"eleitor_id": cpf, "opcao": "A"}
                )
            self.assertEqual(response.status_code, 422)
            self.assertNotIn(cpf, response.text)
            self.assertNotIn(cpf, "\n".join(logs.output))
            publish.assert_not_called()
        self.assertEqual(self.sessao.placar, {"A": 0, "B": 0})
        self.assertEqual(self.sessao.eleitores, set())

    def test_formatado_e_nao_formatado_sao_o_mesmo_eleitor(self):
        with patch("src.controllers.api.publish_scoreboard_update") as publish:
            accepted = self.client.post(
                self.url, json={"eleitor_id": "52998224725", "opcao": "A"}
            )
            duplicate = self.client.post(
                self.url, json={"eleitor_id": "529.982.247-25", "opcao": "B"}
            )
        self.assertEqual(accepted.status_code, 201)
        self.assertEqual(duplicate.status_code, 409)
        self.assertEqual(duplicate.json()["detail"]["codigo"], "voto_duplicado")
        self.assertNotIn("52998224725", duplicate.text)
        self.assertEqual(self.sessao.placar, {"A": 1, "B": 0})
        self.assertEqual(self.sessao.eleitores, {"52998224725"})
        self.assertEqual(publish.call_count, 1)

    def test_votos_concorrentes_com_cpf_em_formatos_diferentes_sao_atomicos(self):
        barrier = Barrier(2)

        def submit(cpf, option):
            barrier.wait(timeout=3)
            return self.client.post(
                self.url, json={"eleitor_id": cpf, "opcao": option}
            )

        with patch("src.controllers.api.publish_scoreboard_update") as publish:
            with ThreadPoolExecutor(max_workers=2) as pool:
                responses = [
                    pool.submit(submit, "52998224725", "A"),
                    pool.submit(submit, "529.982.247-25", "B"),
                ]
                statuses = sorted(future.result(timeout=5).status_code for future in responses)
        self.assertEqual(statuses, [201, 409])
        self.assertEqual(sum(self.sessao.placar.values()), 1)
        self.assertEqual(len(self.sessao.eleitores), 1)
        self.assertEqual(publish.call_count, 1)
