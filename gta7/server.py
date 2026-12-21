#!/usr/bin/env python3
import json, os, re, secrets, sqlite3
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DB = ROOT / 'leaderboard.sqlite3'

def connect():
    db = sqlite3.connect(DB, timeout=10)
    db.execute('CREATE TABLE IF NOT EXISTS players (id INTEGER PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE, token TEXT NOT NULL UNIQUE, best INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)')
    return db

class Handler(BaseHTTPRequestHandler):
    def send_json(self, status, obj):
        data = json.dumps(obj).encode()
        self.send_response(status); self.send_header('Content-Type', 'application/json; charset=utf-8'); self.send_header('Cache-Control', 'no-store'); self.send_header('Content-Length', str(len(data))); self.end_headers(); self.wfile.write(data)
    def do_GET(self):
        route = self.path.split('?', 1)[0]
        if route == '/api/leaderboard':
            with connect() as db:
                rows = db.execute('SELECT name, best FROM players ORDER BY best DESC, created ASC, id ASC LIMIT 20').fetchall()
            return self.send_json(200, {'players': [{'name': n, 'score': s} for n, s in rows]})
        if route in ('/', '/index.html'):
            data = (ROOT / 'index.html').read_bytes()
            self.send_response(200); self.send_header('Content-Type', 'text/html; charset=utf-8'); self.send_header('Cache-Control','no-store'); self.send_header('Content-Length', str(len(data))); self.end_headers(); self.wfile.write(data); return
        self.send_error(404)
    def do_POST(self):
        try:
            size = int(self.headers.get('Content-Length','0'))
            if size < 1 or size > 2048: return self.send_json(400, {'error':'Invalid request.'})
            data = json.loads(self.rfile.read(size))
            if not isinstance(data, dict): raise ValueError()
            if self.path == '/api/register':
                name = data.get('name', '').strip() if isinstance(data.get('name'), str) else ''
                if not re.fullmatch(r'[A-Za-z0-9_ -]{3,20}', name): return self.send_json(400, {'error':'Use 3–20 letters, numbers, spaces, underscores or hyphens.'})
                token = secrets.token_urlsafe(32)
                try:
                    with connect() as db: db.execute('INSERT INTO players(name, token) VALUES (?, ?)', (name, token))
                except sqlite3.IntegrityError: return self.send_json(409, {'error':'That nickname is already taken. Try another.'})
                return self.send_json(201, {'name': name, 'token':token})
            if self.path == '/api/score':
                token, score = data.get('token'), data.get('score')
                if not isinstance(token, str) or not isinstance(score, int) or isinstance(score, bool) or not 0 <= score <= 100000000: return self.send_json(400, {'error':'Invalid score.'})
                with connect() as db:
                    cur = db.execute('UPDATE players SET best = MAX(best, ?) WHERE token = ?', (score, token))
                    if not cur.rowcount: return self.send_json(401, {'error':'Player registration not found.'})
                return self.send_json(200, {'ok':True})
            self.send_json(404, {'error':'Not found.'})
        except (ValueError, json.JSONDecodeError, UnicodeDecodeError): self.send_json(400, {'error':'Invalid request.'})
        except Exception as exc:
            print('Server error:', exc, flush=True); self.send_json(500, {'error':'Server error.'})

if __name__ == '__main__':
    with connect(): pass
    port = int(os.environ.get('PORT', '8000'))
    print(f'Grand City server listening on {port}', flush=True)
    ThreadingHTTPServer(('0.0.0.0', port), Handler).serve_forever()
