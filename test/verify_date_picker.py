"""만천초 3D 참석문(manmanse) — 관리자 일시 달력·시간 선택기 검증

실행:
  LD_LIBRARY_PATH=/workspace/.local/chromelibs/usr/lib/x86_64-linux-gnu:/workspace/work/libs/usr/lib/x86_64-linux-gnu \
    python3 work/manmanse/test/verify_date_picker.py
결과: work/manmanse/test/verify_date_picker.log, 스크린샷 test/shots/*
"""
import asyncio
import functools
import http.server
import json
import os
import socketserver
import sys
import traceback
import urllib.parse

from playwright.async_api import async_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..'))
SHOTS = os.path.join(HERE, 'shots')
os.makedirs(SHOTS, exist_ok=True)
PIN = '2468'  # 테스트 전용 가짜 PIN
ENV = {**os.environ, 'LD_LIBRARY_PATH': '/workspace/.local/chromelibs/usr/lib/x86_64-linux-gnu:/workspace/work/libs/usr/lib/x86_64-linux-gnu'}
ARGS = ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required', '--disable-dev-shm-usage']

LOG = []


def log(msg):
    print(msg)
    LOG.append(str(msg))


class Checker:
    def __init__(self):
        self.passed = 0
        self.failed = []

    def check(self, name, cond, detail=''):
        if cond:
            self.passed += 1
            log(f'  PASS  {name}')
        else:
            self.failed.append(name)
            log(f'  FAIL  {name}  {detail}')

    def eq(self, name, actual, expected):
        self.check(name, str(actual) == str(expected), f'actual={actual!r} expected={expected!r}')


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve():
    socketserver.ThreadingTCPServer.allow_reuse_address = True
    handler = functools.partial(Quiet, directory=ROOT)
    httpd = socketserver.ThreadingTCPServer(('127.0.0.1', 0), handler)
    port = httpd.server_address[1]
    import threading
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, port


STAFF = [
    {'staffId': 'S001', 'name': '이만천', 'role': '교원'},
    {'staffId': 'S002', 'name': '김춘천', 'role': '행정직'},
    {'staffId': 'S003', 'name': '박효자', 'role': '교원'},
    {'staffId': 'S004', 'name': '최소양', 'role': '교육공무직'},
    {'staffId': 'S005', 'name': '한누리', 'role': '교원'},
    {'staffId': 'S006', 'name': '오순희', 'role': '교원'},
    {'staffId': 'S007', 'name': '윤봄내', 'role': '행정직'},
    {'staffId': 'S008', 'name': '강산들', 'role': '교육공무직'},
]


class MockApi:
    def __init__(self):
        self.events = [
            {'eventId': 'E_JS', 'title': '신년회', 'dateText': 'Sun Jan 04 2026 17:30:00 GMT+0900 (Korean Standard Time)', 'location': '춘천명물닭갈비', 'note': '', 'status': 'open', 'showListToAll': True, 'createdAt': '2026-12-23 08:57:32'},
            {'eventId': 'E_KR', 'title': '송년회', 'dateText': '12월 30일 (수) 17시 30분', 'location': '돼지한마리', 'note': '', 'status': 'open', 'showListToAll': True, 'createdAt': '2026-12-22 11:04:24'},
            {'eventId': 'E_DOT', 'title': '점 표기', 'dateText': '2027. 1. 4. (월) 17:30', 'location': '체육관', 'note': '', 'status': 'open', 'showListToAll': True, 'createdAt': '2026-12-21 10:00:00'},
            {'eventId': 'E_BAD', 'title': '옛 자유 입력', 'dateText': '다음 주 화요일 저녁', 'location': '미정', 'note': '', 'status': 'open', 'showListToAll': True, 'createdAt': '2026-12-19 10:00:00'},
        ]
        self.responses = {}
        self.log = []
        self.seq = 0

    def pub(self, e):
        d = dict(e)
        d['counts'] = {'attend': 0, 'absent': 0, 'pending': len(STAFF), 'total': len(STAFF)}
        return d

    def handle(self, action, body):
        if action == 'get':
            evs = sorted([self.pub(e) for e in self.events], key=lambda e: e['createdAt'], reverse=True)
            ev = evs[0] if evs else None
            return {'ok': True, 'version': '1.3.0', 'events': evs, 'event': ev,
                    'counts': ev['counts'] if ev else {'attend': 0, 'absent': 0, 'pending': 0, 'total': 0},
                    'staff': STAFF, 'listVisible': bool(ev and ev['showListToAll']),
                    'responses': []}
        if action == 'adminCheck':
            return {'ok': True, 'unlocked': True} if str(body.get('pin')) == PIN else {'ok': False, 'error': 'PIN_MISMATCH', 'message': '비밀번호가 맞지 않습니다.'}
        if action == 'adminGet':
            if str(body.get('pin')) != PIN:
                return {'ok': False, 'error': 'PIN_MISMATCH', 'message': '비밀번호가 맞지 않습니다.'}
            evs = sorted([self.pub(e) for e in self.events], key=lambda e: e['createdAt'], reverse=True)
            ev = next((e for e in evs if e['eventId'] == body.get('eventId')), None) or (evs[0] if evs else None)
            return {'ok': True, 'events': evs, 'event': ev,
                    'counts': ev['counts'] if ev else {'attend': 0, 'absent': 0, 'pending': 0, 'total': 0},
                    'staff': [{'staffId': s['staffId'], 'name': s['name'], 'role': s['role'], 'active': True} for s in STAFF],
                    'responses': [], 'lists': {}}
        if action == 'adminSaveEvent':
            if str(body.get('pin')) != PIN:
                return {'ok': False, 'error': 'PIN_MISMATCH', 'message': '비밀번호가 맞지 않습니다.'}
            title = str(body.get('title') or '').strip()
            if not title:
                return {'ok': False, 'error': 'BAD_REQUEST', 'message': '모임 이름을 넣어 주세요.'}
            fields = {k: str(body.get(k) or '') for k in ('title', 'dateText', 'location', 'note')}
            fields['status'] = 'closed' if body.get('status') == 'closed' else 'open'
            fields['showListToAll'] = bool(body.get('showListToAll'))
            if body.get('eventId'):
                ev = next((e for e in self.events if e['eventId'] == body['eventId']), None)
                if not ev:
                    return {'ok': False, 'error': 'EVENT_NOT_FOUND', 'message': '수정할 모임을 찾지 못했습니다.'}
                ev.update(fields)
                saved, created = ev, False
            else:
                self.seq += 1
                saved = {'eventId': f'E20261223{self.seq:02d}', 'createdAt': f'2026-12-23 21:{self.seq:02d}:00', **fields}
                self.events.append(saved)
                created = True
            return {'ok': True, 'event': self.pub(saved), 'created': created}
        return {'ok': False, 'error': 'UNKNOWN_ACTION', 'message': '알 수 없는 요청입니다.'}


def make_route_handler(mock):
    async def handler(route):
        req = route.request
        url = urllib.parse.urlparse(req.url)
        if not url.path.endswith('/exec'):
            await route.continue_()
            return
        qs = urllib.parse.parse_qs(url.query)
        headers = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Content-Type': 'text/plain; charset=utf-8'}
        if req.method == 'OPTIONS':
            await route.fulfill(status=204, headers=headers, body='')
            return
        if req.method == 'GET':
            body = {k: v[0] for k, v in qs.items()}
            action = body.get('action', 'get')
        else:
            try:
                body = json.loads(req.post_data or '{}')
            except Exception:
                body = {}
            action = body.get('action', '')
        entry = {'method': req.method, 'action': action}
        if req.method == 'POST':
            entry['body'] = body
        mock.log.append(entry)
        res = mock.handle(action, body)
        await route.fulfill(status=200, headers=headers, body=json.dumps(res, ensure_ascii=False))
    return handler


async def wait_ready(pg):
    await pg.wait_for_function("() => window.__manmanse && window.__manmanse.getDebug().ready === true", timeout=30000)


async def open_admin(pg):
    # 입장 게이트 오버레이가 관리자 버튼을 가리는 화면이므로 JS 클릭으로 연다(실제 관리자 흐름과 동일한 openAdmin 함수).
    await pg.evaluate("document.getElementById('adminBtn').click()")
    await pg.wait_for_function("document.getElementById('adminModal').open === true", timeout=5000)
    if await pg.locator('#adminLogin').is_visible():
        await pg.fill('#adminPin', PIN)
        await pg.click('#adminLogin button[type=submit]')
    await pg.wait_for_function("document.getElementById('adminPanel').hidden === false", timeout=10000)
    await pg.wait_for_timeout(500)


async def select_event(pg, eid):
    await pg.select_option('#admEventSel', eid)
    await pg.wait_for_timeout(500)


async def editor_state(pg):
    return await pg.evaluate("""() => ({
        date: document.getElementById('admEdDate').value,
        hour: document.getElementById('admEdHour').value,
        min: document.getElementById('admEdMin').value,
        prev: document.getElementById('admEdDatePreview').textContent.trim(),
        warnHidden: document.getElementById('admEdDateWarn').hidden,
        warn: document.getElementById('admEdDateWarn').textContent.trim(),
        type: document.getElementById('admEdDate').getAttribute('type')
    })""")


async def run():
    httpd, port = serve()
    base = f'http://127.0.0.1:{port}'
    mock = MockApi()
    C = Checker()
    console_errors = []

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=ARGS, env=ENV)

        # ── 모바일 ──
        log('== 모바일 (390x844) ==')
        ctx = await browser.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True,
                                        locale='ko-KR', timezone_id='Asia/Seoul')
        pg = await ctx.new_page()
        pg.on('console', lambda m: console_errors.append(m.text) if m.type == 'error' else None)
        pg.on('pageerror', lambda e: console_errors.append(f'pageerror: {e}'))
        await pg.route('**/exec*', make_route_handler(mock))
        await pg.goto(f'{base}/?script=https://mock.example/exec', wait_until='load')
        await wait_ready(pg)
        await pg.wait_for_timeout(700)

        gate_txt = await pg.inner_text('#gateEvent')
        C.check('입장 게이트에 읽기 쉬운 일시 표시', '2026년 1월 4일 (일) 17:30' in gate_txt, gate_txt)
        C.check('입장 게이트에 GMT 문자열 미노출', 'GMT' not in gate_txt and 'Sun Jan' not in gate_txt, gate_txt)

        parser_cases = [
            ('Sun Jan 04 2026 17:30:00 GMT+0900 (Korean Standard Time)', '2026-01-04', '17', '30'),
            ('2026년 12월 23일(수) 18:00', '2026-12-23', '18', '00'),
            ('12월 30일 (수) 17시 30분', '2026-12-30', '17', '30'),
            ('2027. 1. 4. (월) 17:30', '2027-01-04', '17', '30'),
            ('2027-01-04T17:30:00', '2027-01-04', '17', '30'),
            ('2027년 1월 4일 (월) 17:30', '2027-01-04', '17', '30'),
        ]
        for text, ed, eh, em in parser_cases:
            got = await pg.evaluate("(t)=>{const p=window.__manmanse.parseDateTimeText(t); return p?[p.date,p.hour,p.min]:null}", text)
            C.eq(f'파서 {text}', got, [ed, eh, em])
        C.check('파서 불가 문자열 null', await pg.evaluate("window.__manmanse.parseDateTimeText('다음 주 화요일 저녁') === null"))

        await open_admin(pg)
        C.eq('날짜 입력 type=date', await pg.get_attribute('#admEdDate', 'type'), 'date')
        C.eq('시 옵션 25개', await pg.eval_on_selector_all('#admEdHour option', 'els => els.length'), 25)
        C.eq('분 옵션 61개', await pg.eval_on_selector_all('#admEdMin option', 'els => els.length'), 61)
        admin_meta = await pg.inner_text('#admEventMeta')
        C.check('관리자 헤더에 읽기 쉬운 일시', '2026년 1월 4일 (일) 17:30' in admin_meta, admin_meta)

        # 기존 이벤트별 자동 채움
        await select_event(pg, 'E_JS')
        await pg.click('#admEditEventBtn')
        await pg.wait_for_selector('#admEditor:not([hidden])', timeout=5000)
        st = await editor_state(pg)
        C.check('JS Date 문자열 자동 채움', st['date'] == '2026-01-04' and st['hour'] == '17' and st['min'] == '30' and st['warnHidden'], st)
        C.eq('JS Date 미리보기', st['prev'], '2026년 1월 4일 (일) 17:30')
        await pg.screenshot(path=os.path.join(SHOTS, '01_mobile_admin_edit.png'))
        await pg.locator('#admEditor').scroll_into_view_if_needed()
        await pg.wait_for_timeout(150)
        await pg.locator('#admEditor').screenshot(path=os.path.join(SHOTS, '01b_mobile_editor.png'))

        await select_event(pg, 'E_KR')
        await pg.click('#admEditEventBtn')
        await pg.wait_for_timeout(250)
        st = await editor_state(pg)
        C.check('연도 없는 한국어 자동 채움', st['date'] == '2026-12-30' and st['hour'] == '17' and st['min'] == '30', st)
        await select_event(pg, 'E_DOT')
        await pg.click('#admEditEventBtn')
        await pg.wait_for_timeout(250)
        st = await editor_state(pg)
        C.check('점 표기 자동 채움', st['date'] == '2027-01-04' and st['hour'] == '17' and st['min'] == '30', st)

        # 파싱 불가 기존 문자열 유지
        await select_event(pg, 'E_BAD')
        await pg.click('#admEditEventBtn')
        await pg.wait_for_timeout(250)
        st = await editor_state(pg)
        C.check('파싱 불가 시 빈칸', st['date'] == '' and st['hour'] == '' and st['min'] == '', st)
        C.check('파싱 불가 안내 표시', (not st['warnHidden']) and '다음 주 화요일 저녁' in st['warn'], st)
        n_before = len(mock.log)
        await pg.click('#admEdSave')
        await pg.wait_for_function("document.getElementById('admEditor').hidden === true", timeout=8000)
        await pg.wait_for_timeout(500)
        saves = [x for x in mock.log[n_before:] if x['action'] == 'adminSaveEvent']
        C.check('파싱 불가 원문 유지 저장', bool(saves) and saves[-1]['body'].get('dateText') == '다음 주 화요일 저녁', saves[-1] if saves else None)

        # 새 모임 등록
        await pg.click('#admNewEventBtn')
        await pg.wait_for_selector('#admEditor:not([hidden])', timeout=5000)
        st = await editor_state(pg)
        C.check('새 모임 폼 빈 값', st['date'] == '' and st['hour'] == '' and st['min'] == '', st)
        await pg.fill('#admEdTitle', '연말 회식')
        await pg.fill('#admEdLoc', '춘천 ○○식당')
        n_before = len(mock.log)
        await pg.click('#admEdSave')
        await pg.wait_for_timeout(250)
        C.check('날짜 없이 저장 시 안내', '날짜' in await pg.inner_text('#admEdErr'), await pg.inner_text('#admEdErr'))
        C.eq('날짜 없이는 요청 없음', len([x for x in mock.log[n_before:] if x['action'] == 'adminSaveEvent']), 0)
        await pg.fill('#admEdDate', '2027-01-04')
        await pg.select_option('#admEdHour', '17')
        await pg.wait_for_timeout(100)
        C.eq('시간 미선택 미리보기', (await pg.inner_text('#admEdDatePreview')).strip(), '2027년 1월 4일 (월) · 시간 미선택')
        await pg.click('#admEdSave')
        await pg.wait_for_timeout(250)
        C.check('시간 없이 저장 시 안내', '시간' in await pg.inner_text('#admEdErr'), await pg.inner_text('#admEdErr'))
        C.eq('시간 없이는 요청 없음', len([x for x in mock.log[n_before:] if x['action'] == 'adminSaveEvent']), 0)
        await pg.select_option('#admEdMin', '30')
        await pg.wait_for_timeout(120)
        C.eq('선택 즉시 미리보기', (await pg.inner_text('#admEdDatePreview')).strip(), '2027년 1월 4일 (월) 17:30')
        await pg.locator('#admEditor').screenshot(path=os.path.join(SHOTS, '02_mobile_new_event.png'))
        n_before = len(mock.log)
        await pg.click('#admEdSave')
        await pg.wait_for_function("document.getElementById('admEditor').hidden === true", timeout=8000)
        await pg.wait_for_timeout(500)
        saves = [x for x in mock.log[n_before:] if x['action'] == 'adminSaveEvent']
        C.check('새 모임 adminSaveEvent 1회', len(saves) == 1, saves)
        C.eq('새 모임 dateText 표준 형식', saves[0]['body'].get('dateText') if saves else '', '2027년 1월 4일 (월) 17:30')
        C.check('새 모임 eventId 없음', bool(saves) and saves[0]['body'].get('eventId') == '', saves)
        created = [e for e in mock.events if e['title'] == '연말 회식']
        C.check('저장된 새 모임 dateText', len(created) == 1 and created[0]['dateText'] == '2027년 1월 4일 (월) 17:30', created)
        C.check('새 모임이 관리자 선택 목록에 표시', '연말 회식' in await pg.inner_text('#admEventSel'), await pg.inner_text('#admEventSel'))

        # 모바일 레이아웃: 편집기 펼친 상태에서 넘침 확인
        await pg.click('#admNewEventBtn')
        await pg.wait_for_selector('#admEditor:not([hidden])', timeout=5000)
        await pg.wait_for_timeout(200)
        over = await pg.evaluate("""() => { const ed = document.getElementById('admEditor'); const row = ed.querySelector('.dt-row'); const card = document.querySelector('#adminModal .modal-card'); return {ed: ed.scrollWidth - ed.clientWidth, row: row.scrollWidth - row.clientWidth, card: card.scrollWidth - card.clientWidth, page: document.documentElement.scrollWidth - innerWidth}; }""")
        C.check('모바일 관리자 편집기 가로 넘침 없음', over['ed'] <= 1 and over['row'] <= 1 and over['card'] <= 1, over)
        C.check('모바일 페이지 가로 넘침 없음', over['page'] <= 1, over)
        await pg.click('#admEdCancel')
        C.check('모바일 콘솔 오류 0건', len(console_errors) == 0, console_errors[:4])
        await ctx.close()

        # ── 데스크톱 ──
        log('== 데스크톱 (1440x900) ==')
        d_errors = []
        ctx2 = await browser.new_context(viewport={'width': 1440, 'height': 900}, locale='ko-KR', timezone_id='Asia/Seoul')
        pg2 = await ctx2.new_page()
        pg2.on('console', lambda m: d_errors.append(m.text) if m.type == 'error' else None)
        pg2.on('pageerror', lambda e: d_errors.append(f'pageerror: {e}'))
        await pg2.route('**/exec*', make_route_handler(mock))
        await pg2.goto(f'{base}/?script=https://mock.example/exec', wait_until='load')
        await wait_ready(pg2)
        await pg2.wait_for_timeout(500)
        await open_admin(pg2)
        await select_event(pg2, 'E_DOT')
        await pg2.click('#admEditEventBtn')
        await pg2.wait_for_selector('#admEditor:not([hidden])', timeout=5000)
        st2 = await editor_state(pg2)
        C.check('데스크톱 점 표기 자동 채움', st2['date'] == '2027-01-04' and st2['hour'] == '17' and st2['min'] == '30', st2)
        await pg2.locator('#admEditor').screenshot(path=os.path.join(SHOTS, '03_desktop_edit.png'))
        over2 = await pg2.evaluate("""() => { const ed = document.getElementById('admEditor'); const row = ed.querySelector('.dt-row'); const card = document.querySelector('#adminModal .modal-card'); return {ed: ed.scrollWidth - ed.clientWidth, row: row.scrollWidth - row.clientWidth, card: card.scrollWidth - card.clientWidth, page: document.documentElement.scrollWidth - innerWidth}; }""")
        C.check('데스크톱 가로 넘침 없음', over2['ed'] <= 1 and over2['row'] <= 1 and over2['card'] <= 1 and over2['page'] <= 1, over2)
        await pg2.click('#admEdCancel')
        await pg2.click('#admNewEventBtn')
        await pg2.wait_for_selector('#admEditor:not([hidden])', timeout=5000)
        await pg2.fill('#admEdTitle', '데스크톱 새 모임')
        await pg2.fill('#admEdDate', '2027-02-01')
        await pg2.select_option('#admEdHour', '12')
        await pg2.select_option('#admEdMin', '00')
        await pg2.fill('#admEdLoc', '체육관')
        await pg2.wait_for_timeout(150)
        C.eq('데스크톱 미리보기', (await pg2.inner_text('#admEdDatePreview')).strip(), '2027년 2월 1일 (월) 12:00')
        await pg2.locator('#admEditor').screenshot(path=os.path.join(SHOTS, '04_desktop_new.png'))
        n_before = len(mock.log)
        await pg2.click('#admEdSave')
        await pg2.wait_for_function("document.getElementById('admEditor').hidden === true", timeout=8000)
        await pg2.wait_for_timeout(400)
        saves = [x for x in mock.log[n_before:] if x['action'] == 'adminSaveEvent']
        C.check('데스크톱 새 모임 저장 payload', bool(saves) and saves[0]['body'].get('dateText') == '2027년 2월 1일 (월) 12:00', saves)
        C.check('데스크톱 콘솔 오류 0건', len(d_errors) == 0, d_errors[:4])
        await ctx2.close()
        await browser.close()

    httpd.shutdown()
    log('')
    log(f'통과 {C.passed}건 · 실패 {len(C.failed)}건')
    if C.failed:
        log('실패 항목: ' + ', '.join(C.failed))
    return 0 if not C.failed and not console_errors else 1


if __name__ == '__main__':
    try:
        code = asyncio.run(run())
    except Exception:
        traceback.print_exc()
        LOG.append(traceback.format_exc())
        code = 2
    open(os.path.join(HERE, 'verify_date_picker.log'), 'w', encoding='utf-8').write('\n'.join(LOG))
    sys.exit(code)
