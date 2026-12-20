from playwright.sync_api import sync_playwright
import jwt,time
base='http://127.0.0.1:8266'
with sync_playwright() as pw:
 b=pw.chromium.launch(args=['--no-sandbox'])
 for w in [390,1366]:
  page=b.new_page(viewport={'width':w,'height':844},service_workers="block")
  page.set_default_timeout(7000)
  errors=[]
  page.on("pageerror",lambda e:errors.append(str(e)))
  page.route('https://**',lambda r:r.abort())
  page.goto(base)
  print(w,page.locator('body').inner_text()[:80],errors)
  page.get_by_role('button',name='Sign In',exact=True).first.click()
  page.locator('input[type=email]').fill('demo@example.org')
  page.locator('input[type=password]').fill('demo-password')
  page.locator('button[type=submit]').first.click()
  page.get_by_text('Cannot reach Supabase',exact=False).first.wait_for()
  print('network failure handled')
  page.reload()
  user={'id':'abc','email':'demo@example.org','aud':'authenticated','user_metadata':{'full_name':'Demo'}}
  token=jwt.encode({'exp':int(time.time())+3600,'sub':'abc','aud':'authenticated'},'x'*40,algorithm='HS256')
  page.route('https://demo.supabase.co/**',lambda r:r.fulfill(json=dict(user=user,access_token=token,refresh_token='test',expires_in=3600,token_type='bearer')))
  page.route('**/api/plans',lambda r:r.fulfill(json=[]))
  page.route('**/api/sessions',lambda r:r.fulfill(json=[]))
  page.route('**/api/chats/companion',lambda r:r.fulfill(json={'messages':[]}))
  page.route('**/api/stats*',lambda r:r.fulfill(json=dict(currentStreak=1,totalTasksCompleted=1,quizzesTaken=1,averageQuizScore=50,plansCreated=0,completionDates=[],recentQuizzes=[dict(quizTitle='Test',score=1,totalQuestions=2,completedAt='2026-12-20',missed=[dict(question='2+2?',answer='Four',explanation='Two pairs')])])))
  page.get_by_role('button',name='Sign In',exact=True).first.click()
  page.locator('input[type=email]').fill('demo@example.org')
  page.locator('input[type=password]').fill('demo-password')
  page.locator('button[type=submit]').first.click()
  page.get_by_role('button',name='Dashboard',exact=True).click()
  page.get_by_text('Reveal answer').click()
  page.get_by_text('Two pairs').wait_for()
  print('review ok',errors)
  page.locator('[title*="Focus Timer"]').click()
  page.get_by_text('50m Deep').click()
  page.get_by_text('▶ Start Focus',exact=True).click()
  page.route('**/api/stats/focus',lambda r: r.fulfill(json={'message':'ok'}))
  page.wait_for_timeout(400)
  with page.expect_request('**/api/stats/focus') as req:
   page.evaluate('''() => {const before=Date.now; Date.now=()=>before()+3001000}''')
  assert req.value.post_data_json['durationMinutes']==50
  print('50 minute timer ok')
  page.goto(base+'/reset-password')
  page.get_by_text('Set a new password').wait_for()
  page.locator('[name=password]').fill('new-password-example')
  page.locator('[name=confirm]').fill('bad-password-example')
  page.get_by_text('Save password').click()
  page.get_by_text('The passwords do not match.').wait_for()
  print('password form ok')
  assert not errors
  page.close()
