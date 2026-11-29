import logging
import re
import uuid
import json
import queue
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from threading import Lock
from asyncio import to_thread
from typing import Literal

from fastapi import FastAPI, HTTPException, Request
from fastapi.exception_handlers import http_exception_handler, request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, StrictInt, StrictStr, field_validator, model_validator
from starlette.exceptions import HTTPException as StarletteHTTPException

from ..log_operacional import configurar_logs, registrar
from ..services.broker import (
    PublicacaoFalhou, declare_voting_exchange, publish_scoreboard_update,
    start_scoreboard_consumer, stop_scoreboard_consumer, subscribe_scoreboard,
    unsubscribe_scoreboard,
)
from ..voting import SessaoVotacao, VotoRejeitado

logger = logging.getLogger(__name__)
_publicacao_lock = Lock()
# Serializa criação/substituição, snapshots e toda a operação de voto.
# O lock também cobre a publicação: assim uma substituição não termina antes
# que o evento de um voto aceito na sessão anterior seja publicado.
_session_lock = Lock()
MAX_DURACAO_MINUTOS = 43_200  # 30 dias; limita também o cálculo do timedelta/fim.


@asynccontextmanager
async def lifespan(app: FastAPI):
    configurar_logs()
    declare_voting_exchange()
    app.state.sessoes = {}
    app.state.metadados = {}
    start_scoreboard_consumer()
    yield
    stop_scoreboard_consumer()


app = FastAPI(lifespan=lifespan)


@app.get("/health")
def health():
    return {"status": "ok"}


class RequisicaoOpcao(BaseModel):
    model_config = ConfigDict(extra="forbid")
    codigo: Literal["A", "B", "C"]
    descricao: StrictStr = Field(min_length=1, max_length=500)

    @field_validator("descricao")
    @classmethod
    def validar_descricao(cls, value):
        if not value.strip() or not value.isprintable() or value != value.strip():
            raise ValueError("A descrição deve ser texto válido sem espaços nas extremidades.")
        return value


class RequisicaoSessao(BaseModel):
    model_config = ConfigDict(extra="forbid")
    titulo: StrictStr = Field(min_length=1, max_length=200)
    opcoes: list[RequisicaoOpcao]
    duracao_minutos: StrictInt = Field(gt=0, le=MAX_DURACAO_MINUTOS)

    @field_validator("titulo")
    @classmethod
    def validar_titulo(cls, value):
        if not value.strip() or not value.isprintable() or value != value.strip():
            raise ValueError("O título deve ser texto válido sem espaços nas extremidades.")
        return value

    @model_validator(mode="after")
    def validar_opcoes(self):
        if len(self.opcoes) != 3 or {opcao.codigo for opcao in self.opcoes} != {"A", "B", "C"}:
            raise ValueError("A sessão deve conter exatamente uma opção A, B e C.")
        descricoes = [" ".join(opcao.descricao.split()).casefold() for opcao in self.opcoes]
        if len(set(descricoes)) != len(descricoes):
            raise ValueError("As descrições das opções devem ser únicas.")
        return self


class RequisicaoVoto(BaseModel):
    model_config = ConfigDict(extra="forbid")
    eleitor_id: StrictStr = Field(min_length=11, max_length=14)
    opcao: StrictStr = Field(min_length=1, max_length=100)

    @field_validator("eleitor_id")
    @classmethod
    def validar_cpf(cls, valor):
        return normalizar_cpf(valor)

    @field_validator("opcao")
    @classmethod
    def validar_opcao(cls, valor):
        if not valor.strip() or not valor.isprintable() or valor != valor.strip():
            raise ValueError("Use texto sem controles ou espaços nas extremidades.")
        return valor


class RespostaVoto(BaseModel):
    mensagem: str
    sessao_id: str
    placar: dict[str, int]
    aviso: str | None = None


def _iso_utc(value: datetime) -> str:
    return value.astimezone(timezone.utc).isoformat()


def normalizar_cpf(value: str) -> str:
    """Valida CPF formatado ou somente com 11 dígitos ASCII e retorna seus dígitos."""
    if re.fullmatch(r"[0-9]{11}", value):
        digits = value
    elif re.fullmatch(r"[0-9]{3}\.[0-9]{3}\.[0-9]{3}-[0-9]{2}", value):
        digits = value.replace(".", "").replace("-", "")
    else:
        raise ValueError("CPF inválido.")

    if len(set(digits)) == 1:
        raise ValueError("CPF inválido.")

    numbers = [int(digit) for digit in digits]
    first = sum(number * weight for number, weight in zip(numbers[:9], range(10, 1, -1)))
    first_check = 0 if first % 11 < 2 else 11 - first % 11
    second = sum(number * weight for number, weight in zip(numbers[:9], range(11, 2, -1)))
    second += first_check * 2
    second_check = 0 if second % 11 < 2 else 11 - second % 11
    if numbers[9:] != [first_check, second_check]:
        raise ValueError("CPF inválido.")
    return digits


def _snapshot(session, metadata, now=None):
    now = now or datetime.now(timezone.utc)
    score = session.obter_placar()
    return {
        "id": session.id,
        "titulo": metadata["titulo"],
        "opcoes": [
            {"codigo": code, "descricao": metadata["descricoes"][code], "votos": score[code]}
            for code in session.opcoes
        ],
        "inicio": _iso_utc(session.inicio),
        "fim": _iso_utc(session.fim),
        "estado": "em_andamento" if session.inicio <= now < session.fim else "encerrada",
        "atualizado_em": _iso_utc(metadata["atualizado_em"]),
        "hora_servidor": _iso_utc(now),
    }


@app.post("/sessoes", status_code=201)
def criar_sessao(request: RequisicaoSessao):
    inicio = datetime.now(timezone.utc)
    fim = inicio + timedelta(minutes=request.duracao_minutos)
    session_id = str(uuid.uuid4())
    session = SessaoVotacao([opcao.codigo for opcao in request.opcoes], inicio, fim, session_id)
    metadata = {
        "titulo": request.titulo,
        "descricoes": {opcao.codigo: opcao.descricao for opcao in request.opcoes},
        "atualizado_em": inicio,
    }
    with _session_lock:
        app.state.sessoes.clear()
        app.state.metadados.clear()
        app.state.sessoes[session.id] = session
        app.state.metadados[session.id] = metadata
        return _snapshot(session, metadata, inicio)


@app.get("/sessoes/atual")
def obter_sessao_atual():
    with _session_lock:
        if not app.state.sessoes:
            raise HTTPException(404, detail={"codigo": "sessao_inexistente",
                                             "mensagem": "Sessão não encontrada."})
        session_id, session = next(iter(app.state.sessoes.items()))
        return _snapshot(session, app.state.metadados[session_id])


@app.get("/sessoes/atual/eventos")
async def eventos_sessao_atual(request: Request):
    async def stream():
        subscriber = subscribe_scoreboard()
        try:
            with _session_lock:
                if app.state.sessoes:
                    session_id, session = next(iter(app.state.sessoes.items()))
                    initial = _snapshot(session, app.state.metadados[session_id])
                else:
                    initial = None
            yield f"event: snapshot\ndata: {json.dumps(initial, ensure_ascii=False)}\n\n"
            while True:
                if await request.is_disconnected():
                    break
                try:
                    event = await to_thread(subscriber.get, True, 15)
                    logger.info("sse_evento_recebido sessao_id=%s", event.get("sessao_id"))
                    with _session_lock:
                        current_id = next(iter(app.state.sessoes), None)
                    if event.get("sessao_id") == current_id:
                        yield f"event: placar\ndata: {json.dumps(event, ensure_ascii=False)}\n\n"
                except queue.Empty:
                    yield ": keep-alive\n\n"
        finally:
            unsubscribe_scoreboard(subscriber)

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.post("/sessoes/{sessao_id}/votos", status_code=201, response_model=RespostaVoto,
          response_model_exclude_none=True,
          responses={400: {"description": "Opção inválida"},
                     403: {"description": "Fora do prazo"},
                     404: {"description": "Sessão inexistente"},
                     409: {"description": "Voto duplicado"}})
def registrar_voto(sessao_id: str, voto: RequisicaoVoto):
    with _session_lock:
        session = app.state.sessoes.get(sessao_id)
        if session is None:
            registrar(logger, logging.WARNING, "voto", "rejeitado", sessao_id=sessao_id,
                      motivo="sessao_inexistente")
            raise HTTPException(404, detail={"codigo": "sessao_inexistente",
                                             "mensagem": "Sessão não encontrada."})
        try:
            scoreboard = session.registrar_voto(voto.eleitor_id, voto.opcao)
        except VotoRejeitado as error:
            status = {"opcao_invalida": 400, "fora_do_prazo": 403, "voto_duplicado": 409}
            registrar(logger, logging.WARNING, "voto", "rejeitado", sessao_id=sessao_id,
                      motivo=error.codigo)
            raise HTTPException(status[error.codigo],
                                detail={"codigo": error.codigo, "mensagem": str(error)}) from error

        metadata = app.state.metadados[sessao_id]
        metadata["atualizado_em"] = datetime.now(timezone.utc)
        registrar(logger, logging.INFO, "voto", "aceito", sessao_id=session.id)
        response = {"mensagem": "Voto registrado com sucesso.",
                    "sessao_id": session.id, "placar": scoreboard}
        try:
            with _publicacao_lock:
                publish_scoreboard_update(session.id, scoreboard)
        except PublicacaoFalhou:
            response["aviso"] = ("Voto registrado, mas a atualização da apuração "
                                 "não pôde ser publicada.")
        return response


@app.exception_handler(RequestValidationError)
async def registrar_erro_validacao(request: Request, error: RequestValidationError):
    if request.scope.get("endpoint") is registrar_voto:
        errors = error.errors()
        registrar(logger, logging.WARNING, "voto", "rejeitado",
                  sessao_id=request.path_params["sessao_id"],
                  motivo="validacao_invalida",
                  tipos_erro=sorted({item["type"] for item in errors}))
        # Pydantic includes the submitted value in its default error details.
        # Never return the CPF (valid or not) in a validation response.
        return JSONResponse(status_code=422, content={
            "detail": [
                {key: value for key, value in item.items() if key not in {"input", "ctx"}}
                for item in errors
            ]
        })
    return await request_validation_exception_handler(request, error)


@app.exception_handler(StarletteHTTPException)
async def registrar_erro_leitura(request: Request, error: StarletteHTTPException):
    if (request.scope.get("endpoint") is registrar_voto and
            error.status_code == 400 and isinstance(error.detail, str)):
        registrar(logger, logging.WARNING, "voto", "rejeitado",
                  sessao_id=request.path_params["sessao_id"], motivo="corpo_invalido")
    return await http_exception_handler(request, error)
