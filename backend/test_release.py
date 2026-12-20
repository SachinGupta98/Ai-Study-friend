"""Run from backend with python -m unittest test_release. Uses an isolated database."""
import os
import tempfile
import time
import unittest
from unittest.mock import patch
import jwt
import httpx
from fastapi.testclient import TestClient

tmp = tempfile.TemporaryDirectory()
os.environ.update(DATABASE_URL="sqlite:///"+tmp.name+"/test.sqlite",
                  SUPABASE_URL="https://demo.supabase.co",
                  SUPABASE_ANON_KEY="sb_publishable_test", SUPABASE_JWT_SECRET="test"*12,
                  GROQ_API_KEY="test-server-only")
from main import app
from routers.stats import _compute_streak
from datetime import date
from uuid import uuid4


def headers(uid, **claims):
    data = dict(sub=uid, aud="authenticated", iss="https://demo.supabase.co/auth/v1",
                exp=int(time.time())+3600, email=uid+"@example.org")
    token = jwt.encode({**data, **claims}, os.environ["SUPABASE_JWT_SECRET"], algorithm="HS256")
    return {"Authorization":"Bearer "+token}


class Release(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app, headers=headers(str(uuid4())))

    def test_config(self):
        res = self.client.get("/api/config")
        self.assertEqual(set(res.json()), {"key","url"})
        with patch.dict(os.environ, SUPABASE_ANON_KEY="sb_secret_demo"):
            self.assertEqual(self.client.get("/api/config").status_code,503)

    def test_session(self):
        for claims in [dict(exp=1),dict(aud="other"),dict(iss="other")]:
            self.assertEqual(self.client.get("/api/auth/me", headers=headers("demo", **claims)).status_code,401)
        self.assertEqual(self.client.get("/api/auth/me").status_code,200)

    def test_focus(self):
        for n in [-1,0,181,"25"]:
            self.assertEqual(self.client.post("/api/stats/focus",json={"durationMinutes":n}).status_code,422)
        for n in [25,50]:
            self.assertEqual(self.client.post("/api/stats/focus",json={"durationMinutes":n}).status_code,200)
        stats = self.client.get("/api/stats?tz=Asia/Kolkata").json()
        self.assertEqual((stats["totalStudyMinutes"],stats["studySessionsCount"],stats["currentStreak"]),(75,2,1))

    def test_quiz(self):
        record = dict(score=3,totalQuestions=2,completedAt="ignored",quizTitle="Test")
        self.assertEqual(self.client.post("/api/stats/quiz",json={"result":record}).status_code,422)
        record.update(score=1, missed=[dict(question="1+1",answer="2",explanation="Addition")])
        for i in range(11):
            self.assertEqual(self.client.post("/api/stats/quiz",json={"result":record}).status_code,200)
        stats = self.client.get("/api/stats").json()
        self.assertEqual((len(stats["recentQuizzes"]),stats["quizzesTaken"],stats["averageQuizScore"]),(10,11,50))
        self.assertEqual(stats["recentQuizzes"][0]["missed"][0]["answer"],"2")

    def test_streak(self):
        self.assertEqual(_compute_streak(["2026-01-01","2025-12-31"],date(2026,1,2)),2)
        self.assertEqual(_compute_streak(["2026-01-01"],date(2026,1,3)),0)

    def test_data(self):
        for name in ("plans","sessions"):
            path="/api/"+name
            payload={"id":"a","data":{"id":"a","subject":"Physics"}}
            self.assertEqual(self.client.post(path,json=payload).status_code,200)
            self.assertEqual(self.client.get(path).json(),[payload])
            self.assertEqual(self.client.get(path,headers=headers(str(uuid4()))).json(),[])
            self.assertEqual(self.client.delete(path+"/a").status_code,204)

    def test_ai(self):
        async def send(client,request,**kwargs):
            self.assertEqual(request.headers["Authorization"], "Bearer test-server-only")
            return httpx.Response(200,content=b"data: hello\n\n",headers={"content-type":"text/event-stream"})
        with patch.object(httpx.AsyncClient,"send",send):
            res=self.client.post("/api/ai/chat",json={"model":"openai/gpt-oss-120b","stream":True,
                                                       "messages":[{"role":"user","content":"Hi"}]})
            self.assertEqual(res.text,"data: hello\n\n")

    def test_status(self):
        with patch("routers.status.httpx.get", return_value=httpx.Response(200,json={})):
            data=self.client.get("/api/status").json()
            self.assertEqual(data, {"auth":"reachable","database":"reachable","aiConfigured":True})
