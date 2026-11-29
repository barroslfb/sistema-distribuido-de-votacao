import json
import os
import logging
import threading
import queue
from datetime import datetime, timezone

import pika

from ..log_operacional import registrar

EXCHANGE_NAME = "apuracao.votos"
logger = logging.getLogger(__name__)
_subscribers = set()
_subscribers_lock = threading.Lock()
_consumer_thread = None
_consumer_stop = threading.Event()
_consumer_connection = None
_consumer_channel = None


class PublicacaoFalhou(RuntimeError):
    """Não foi possível publicar a atualização de apuração no RabbitMQ."""


def _broadcast(evento):
    logger.info("rabbitmq_evento_consumido sessao_id=%s", evento.get("sessao_id"))
    publish_to_scoreboard_subscribers(evento)


def publish_to_scoreboard_subscribers(evento):
    with _subscribers_lock:
        subscribers = tuple(_subscribers)
    for subscriber in subscribers:
        try:
            subscriber.put_nowait(evento)
        except queue.Full:
            # Drop a stale queued update; the next event carries a fresh scoreboard.
            try:
                subscriber.get_nowait()
                subscriber.put_nowait(evento)
            except (queue.Empty, queue.Full):
                pass


def _consume_updates():
    global _consumer_connection, _consumer_channel
    connection = None
    while not _consumer_stop.is_set():
        try:
            connection = pika.BlockingConnection(pika.URLParameters(_rabbitmq_url()))
            channel = connection.channel()
            _consumer_connection = connection
            _consumer_channel = channel
            channel.exchange_declare(exchange=EXCHANGE_NAME, exchange_type="fanout")
            result = channel.queue_declare(queue="", exclusive=True, auto_delete=True)
            channel.queue_bind(exchange=EXCHANGE_NAME, queue=result.method.queue)
            channel.basic_consume(
                queue=result.method.queue,
                auto_ack=True,
                on_message_callback=lambda _ch, _method, _props, body: _broadcast(json.loads(body)),
            )
            connection.process_data_events(time_limit=0)
            registrar(logger, logging.INFO, "rabbitmq_assinatura", "sucesso",
                      exchange=EXCHANGE_NAME, finalidade="sse")
            channel.start_consuming()
        except Exception as exc:
            if not _consumer_stop.is_set():
                registrar(logger, logging.ERROR, "rabbitmq_consumo", "falha",
                          exchange=EXCHANGE_NAME, finalidade="sse",
                          motivo=type(exc).__name__)
                _consumer_stop.wait(1)
        finally:
            _consumer_connection = None
            _consumer_channel = None
            if connection is not None and connection.is_open:
                connection.close()
                connection = None


def start_scoreboard_consumer():
    global _consumer_thread
    _consumer_stop.clear()
    if _consumer_thread is None or not _consumer_thread.is_alive():
        _consumer_thread = threading.Thread(
            target=_consume_updates, name="rabbitmq-sse-consumer", daemon=True
        )
        _consumer_thread.start()


def stop_scoreboard_consumer():
    _consumer_stop.set()
    if _consumer_thread is not None and _consumer_connection and _consumer_connection.is_open:
        try:
            _consumer_connection.add_callback_threadsafe(_consumer_channel.stop_consuming)
        except Exception:
            pass
    if _consumer_thread is not None:
        _consumer_thread.join(timeout=2)
    with _subscribers_lock:
        _subscribers.clear()


def subscribe_scoreboard():
    subscriber = queue.Queue(maxsize=1)
    with _subscribers_lock:
        _subscribers.add(subscriber)
    return subscriber


def unsubscribe_scoreboard(subscriber):
    with _subscribers_lock:
        _subscribers.discard(subscriber)


def _rabbitmq_url():
    return os.getenv("RABBITMQ_URL", "amqp://guest:guest@localhost:5672/")


def declare_voting_exchange():
    """Connect briefly to RabbitMQ and declare the voting fanout exchange."""
    try:
        parameters = pika.URLParameters(_rabbitmq_url())
        connection = pika.BlockingConnection(parameters)
    except Exception as exc:
        registrar(logger, logging.ERROR, "rabbitmq_conexao", "falha",
                  exchange=EXCHANGE_NAME, finalidade="declaracao", motivo=type(exc).__name__)
        raise RuntimeError(
            "Não foi possível conectar ao RabbitMQ; verifique a disponibilidade do broker e RABBITMQ_URL."
        ) from None
    registrar(logger, logging.INFO, "rabbitmq_conexao", "sucesso",
              exchange=EXCHANGE_NAME, finalidade="declaracao")

    declaration_failed = False
    try:
        channel = connection.channel()
        channel.exchange_declare(exchange=EXCHANGE_NAME, exchange_type="fanout")
        registrar(logger, logging.INFO, "rabbitmq_declaracao", "sucesso", exchange=EXCHANGE_NAME)
    except Exception as exc:
        declaration_failed = True
        registrar(logger, logging.ERROR, "rabbitmq_declaracao", "falha",
                  exchange=EXCHANGE_NAME, motivo=type(exc).__name__)
        raise RuntimeError(
            f"Não foi possível declarar a exchange {EXCHANGE_NAME!r} (fanout) no RabbitMQ."
        ) from None
    finally:
        try:
            connection.close()
        except Exception as exc:
            registrar(logger, logging.WARNING, "rabbitmq_encerramento", "falha",
                      exchange=EXCHANGE_NAME, finalidade="declaracao", motivo=type(exc).__name__)
            if not declaration_failed:
                raise RuntimeError("Não foi possível encerrar a conexão inicial com o RabbitMQ.") from None


def publish_scoreboard_update(sessao_id, placar, data_hora=None):
    if data_hora is None:
        data_hora = datetime.now(timezone.utc)
    evento = {
        "sessao_id": sessao_id,
        "placar": dict(placar),
        "data_hora": data_hora.astimezone(timezone.utc).isoformat(),
    }
    corpo = json.dumps(evento, ensure_ascii=False).encode("utf-8")

    try:
        parameters = pika.URLParameters(_rabbitmq_url())
        parameters.connection_attempts = 1
        parameters.socket_timeout = 5
        connection = pika.BlockingConnection(parameters)
    except Exception as exc:
        registrar(logger, logging.ERROR, "rabbitmq_conexao", "falha", sessao_id=sessao_id,
                  exchange=EXCHANGE_NAME, finalidade="publicacao", motivo=type(exc).__name__)
        raise PublicacaoFalhou(
            "Não foi possível conectar ao RabbitMQ para publicar a apuração."
        ) from None
    registrar(logger, logging.INFO, "rabbitmq_conexao", "sucesso", sessao_id=sessao_id,
              exchange=EXCHANGE_NAME, finalidade="publicacao")

    try:
        channel = connection.channel()
        channel.basic_publish(
            exchange=EXCHANGE_NAME,
            routing_key="",
            body=corpo,
            properties=pika.BasicProperties(content_type="application/json"),
        )
    except Exception as exc:
        registrar(logger, logging.ERROR, "rabbitmq_publicacao", "falha",
                  sessao_id=sessao_id, exchange=EXCHANGE_NAME, motivo=type(exc).__name__)
        raise PublicacaoFalhou(
            f"Não foi possível publicar a apuração na exchange {EXCHANGE_NAME!r}."
        ) from None
    finally:
        try:
            connection.close()
        except Exception as exc:
            registrar(logger, logging.WARNING, "rabbitmq_encerramento", "falha", sessao_id=sessao_id,
                      exchange=EXCHANGE_NAME, finalidade="publicacao", motivo=type(exc).__name__)
    registrar(logger, logging.INFO, "rabbitmq_publicacao", "sucesso",
              sessao_id=sessao_id, exchange=EXCHANGE_NAME, data_hora=evento["data_hora"])
    return evento
