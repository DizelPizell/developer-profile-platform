from app.identity import e2e_session
from app.settings import settings


def test_session_opens_the_cabinet(make_auth_client, db_session):
    made = e2e_session.run(db_session, 77001, "E2E-User")
    assert made["slug"] == "e2e-user"
    client = make_auth_client(cookies={settings.session_cookie_name: made["token"]})
    me = client.get("/api/v1/auth/me")
    assert me.status_code == 200, me.text
    assert me.json()["github_login"] == "E2E-User"
    assert me.json()["terms_accepted"] is False


def test_recruiter_session(make_auth_client, db_session):
    made = e2e_session.run_recruiter(db_session, "77003", "e2e.hr")
    assert list(made) == ["token"]
    client = make_auth_client(cookies={settings.session_cookie_name: made["token"]})
    me = client.get("/api/v1/auth/me")
    assert me.status_code == 200, me.text
    assert me.json()["kind"] == "RECRUITER"
    assert me.json()["yandex_login"] == "e2e.hr"
    assert me.json()["terms_accepted"] is False


def test_refused_in_production(monkeypatch, capsys):
    monkeypatch.setattr(settings, "app_env", "production")
    assert e2e_session.main(["77002", "someone"]) == 1
    assert e2e_session.main(["--recruiter", "77002", "someone"]) == 1
    assert capsys.readouterr().out == ""


def test_usage(capsys):
    assert e2e_session.main(["not-a-number", "someone"]) == 2
    assert e2e_session.main(["--recruiter", "77002"]) == 2
    assert "usage" in capsys.readouterr().out
