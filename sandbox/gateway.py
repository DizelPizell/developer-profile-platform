"""Opens project copies in the browser: a page with the projects and a proxy to each session."""

import asyncio
import html
import secrets
import time
from dataclasses import dataclass

from aiohttp import ClientSession, ClientTimeout, WSMsgType, web

import e2b_vm

HOST = "127.0.0.1"
PORT = 8090
SESSION_SECONDS = 15 * 60
# E2B's own deadline is a safety net for a dead gateway, so it comes a little later.
NET_SECONDS = 15
HOP_HEADERS = {
    "connection",
    "keep-alive",
    "proxy-connection",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
}


@dataclass
class Session:
    sandbox_id: str
    port: int
    expires_at: float


class Gateway:
    def __init__(self, seconds: int, port: int) -> None:
        self.seconds = seconds
        self.port = port
        self.sessions: dict[str, Session] = {}

    def app(self) -> web.Application:
        app = web.Application(client_max_size=10 * 1024 * 1024)
        app.router.add_route("*", "/{path:.*}", self.handle)
        app.cleanup_ctx.append(self.lifetime)
        return app

    async def lifetime(self, _app: web.Application):
        for sandbox_id in await e2b_vm.sessions():  # left by a gateway that was killed
            await e2b_vm.stop_session(sandbox_id)
        self.client = ClientSession(auto_decompress=False, timeout=ClientTimeout(total=None))
        sweeper = asyncio.create_task(self.sweep())
        yield
        sweeper.cancel()
        # Asks E2B, not self.sessions: a session being created now is not there yet.
        for sandbox_id in await e2b_vm.sessions():
            await e2b_vm.stop_session(sandbox_id)
        await self.client.close()

    async def sweep(self) -> None:
        while True:
            for key, session in list(self.sessions.items()):
                if session.expires_at <= time.time():
                    try:
                        await e2b_vm.stop_session(session.sandbox_id)
                    except Exception as error:  # tried again in a second; E2B's deadline helps
                        print(f"session is not stopped: {error}", flush=True)
                        continue
                    self.sessions.pop(key, None)
            await asyncio.sleep(1)

    async def handle(self, request: web.Request) -> web.StreamResponse:
        name = request.host.partition(":")[0]
        if name.endswith(".localhost"):
            session = self.sessions.get(name.removesuffix(".localhost"))
            if session is None or session.expires_at <= time.time():
                return page("Сеанс завершён", "<p>Копия удалена вместе с данными.</p>", 410)
            return await self.proxy(request, session)
        # A name check, so that a foreign site cannot reach the page through its own domain.
        if name not in ("localhost", HOST):
            raise web.HTTPForbidden()
        if request.path == "/" and request.method == "GET":
            return self.index()
        if request.path == "/sessions" and request.method == "POST":
            return await self.start(request)
        raise web.HTTPNotFound()

    def index(self) -> web.Response:
        rows = "".join(
            f'<li><form method="post" action="/sessions">'
            f'<button name="project" value="{html.escape(name)}">Открыть</button> '
            f"{html.escape(name)} — {project['kind']}, {project['sha'][:7]}</form></li>"
            for name, project in e2b_vm.projects().items()
        )
        return page("Песочница", f"<ul>{rows}</ul>" if rows else "<p>Проектов нет.</p>")

    async def start(self, request: web.Request) -> web.Response:
        origin = request.headers.get("Origin")
        if origin and origin != f"http://{request.host}":
            raise web.HTTPForbidden()
        project = e2b_vm.projects().get(str((await request.post()).get("project")))
        if project is None:
            raise web.HTTPNotFound()
        expires_at = time.time() + self.seconds
        try:
            sandbox_id = await e2b_vm.start_session(project, self.seconds + NET_SECONDS)
        except Exception as error:
            print(f"session is not started: {error}", flush=True)
            return page("Не удалось открыть", "<p>Свободных мест нет, попробуйте позже.</p>", 503)
        key = secrets.token_hex(8)
        self.sessions[key] = Session(sandbox_id, project["port"], expires_at)
        raise web.HTTPSeeOther(f"http://{key}.localhost:{self.port}{project['path']}")

    async def proxy(self, request: web.Request, session: Session) -> web.StreamResponse:
        target = f"http://{e2b_vm.PROXY}{request.raw_path}"
        extra = e2b_vm.proxy_headers(session.sandbox_id, session.port)
        if request.headers.get("Upgrade", "").lower() == "websocket":
            return await self.websocket(request, target, extra, session)
        # Host too: E2B routes by it and refuses a name it does not know.
        dropped = HOP_HEADERS | {"host"} | {name.lower() for name in extra}
        headers = [(k, v) for k, v in request.headers.items() if k.lower() not in dropped]
        async with self.client.request(
            request.method,
            target,
            headers=headers + list(extra.items()),
            data=request.content if request.body_exists else None,
            allow_redirects=False,
        ) as answer:
            response = web.StreamResponse(status=answer.status, reason=answer.reason)
            for key, value in answer.headers.items():
                if key.lower() not in HOP_HEADERS:
                    response.headers.add(key, value)
            await response.prepare(request)
            async for chunk in answer.content.iter_any():
                await response.write(chunk)
            return response

    async def websocket(
        self, request: web.Request, target: str, extra: dict[str, str], session: Session
    ) -> web.StreamResponse:
        wanted = request.headers.get("Sec-WebSocket-Protocol", "")
        protocols = [item.strip() for item in wanted.split(",") if item.strip()]
        async with self.client.ws_connect(
            target, headers=extra, protocols=protocols, max_msg_size=0
        ) as inside:
            outside = web.WebSocketResponse(
                protocols=[inside.protocol] if inside.protocol else [], max_msg_size=0
            )
            await outside.prepare(request)

            async def copy(source, destination) -> None:
                async for message in source:
                    if message.type is WSMsgType.TEXT:
                        await destination.send_str(message.data)
                    elif message.type is WSMsgType.BINARY:
                        await destination.send_bytes(message.data)

            copies = [
                asyncio.create_task(copy(outside, inside)),
                asyncio.create_task(copy(inside, outside)),
            ]
            # Ends with the session too: a VM that is gone may leave the connection hanging.
            await asyncio.wait(
                copies,
                timeout=max(0, session.expires_at - time.time()),
                return_when=asyncio.FIRST_COMPLETED,
            )
            for task in copies:
                task.cancel()
            await outside.close()
            return outside


def page(title: str, body: str, status: int = 200) -> web.Response:
    text = f'<!doctype html><html lang="ru"><meta charset="utf-8"><title>{title}</title>'
    return web.Response(
        text=f"{text}<h1>{title}</h1>{body}</html>", content_type="text/html", status=status
    )


def serve(seconds: int = SESSION_SECONDS, port: int = PORT) -> None:
    web.run_app(Gateway(seconds, port).app(), host=HOST, port=port, shutdown_timeout=2)
