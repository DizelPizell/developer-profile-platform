"""Counts visits in PostgreSQL over one long-lived connection, so a copy must keep it alive."""

import os
from http.server import BaseHTTPRequestHandler, HTTPServer

import psycopg

db = psycopg.connect(os.environ["DATABASE_URL"], autocommit=True)
db.execute("CREATE TABLE IF NOT EXISTS visits (id bigserial PRIMARY KEY)")


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        db.execute("INSERT INTO visits DEFAULT VALUES")
        count = db.execute("SELECT count(*) FROM visits").fetchone()[0]
        body = f"<!doctype html><title>sample-compose</title><p>visits: {count}</p>".encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


HTTPServer(("0.0.0.0", 8000), Handler).serve_forever()
