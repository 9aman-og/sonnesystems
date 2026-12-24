"""The main guest flow, and every way Lyfe could lose work.

Run with Playwright installed:  python lyfe/tests/guest_flow.py [name filter]
Uses the installed Chrome, or CHROMIUM_PATH. Serves the site itself. No real
sign-in and no outside requests: a stand-in replaces the account service.
"""
from pathlib import Path
import functools, http.server, json, os, sys, threading, traceback
from datetime import date, timedelta
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=ROOT))
threading.Thread(target=server.serve_forever, daemon=True).start()
BASE = f"http://127.0.0.1:{server.server_port}"
TOKEN = "sb-rfjqqixgevlgjeybeedw-auth-token"
ACCOUNT = """window.supabase={createClient(){
 const user={id:'u1',email:'t@example.test',user_metadata:{name:'Test Person'}},session={access_token:'x',user};
 const row=()=>JSON.parse(localStorage.getItem('fake.account')||'null'),put=r=>localStorage.setItem('fake.account',JSON.stringify(r));
 const net=()=>{if(!navigator.onLine)throw Error('offline')};
 return {auth:{onAuthStateChange(){},async getSession(){return {data:{session},error:null}},async signOut(){}},
 channel(){return {on(a,b,fn){window.__remote=fn;return this},subscribe(){return this}}},
 from(){let want={},change=null;const q={select(){return change?q.run():q},eq(k,v){want[k]=v;return q},
  async maybeSingle(){net();return {data:row(),error:null}},
  async insert(r){net();if(row())return {error:{code:'23505'}};put(r);return {error:null}},
  update(r){change=r;return q},async run(){net();const now=row();if(!now||now.rev!==want.rev)return {data:[],error:null};put({...now,...change});return {data:[{rev:change.rev}],error:null}}};return q}}}};"""


def iso(days=0):
    return (date.today() + timedelta(days=days)).isoformat()


class Lyfe:
    """One person with their own browser."""

    def __init__(self, browser, width=1200, height=850, installed=False, **options):
        self.context = browser.new_context(viewport={"width": width, "height": height}, service_workers="allow" if installed else "block",
                                           accept_downloads=True, reduced_motion="reduce", locale="en-GB", **options)
        self.errors, self.installed = [], installed
        self.page = self.tab()

    def tab(self):
        page = self.context.new_page()
        page.set_default_timeout(6000)
        page.on("pageerror", lambda e: self.errors.append(str(e)[:200]))
        page.on("console", lambda m: self.errors.append(m.text[:200]) if m.type == "error" and "ERR_" not in m.text else None)
        if not self.installed:
            page.route("**/*", self.route)
        return page

    def route(self, route):
        url = route.request.url
        if url.startswith(BASE):
            route.continue_()
        elif "cdn.jsdelivr.net" in url:
            route.fulfill(body=ACCOUNT, content_type="text/javascript")
        elif "supabase.co" in url:
            route.fulfill(body='{"external":{"google":true}}', content_type="application/json")
        else:
            self.errors.append("outside request " + url[:120])
            route.abort()

    def open(self, view="", page=None):
        page = page or self.page
        page.goto(BASE + "/lyfe/" + ("#/" + view if view else ""))
        page.wait_for_selector("#main > *")

    def seed(self, data=None, raw=None, key="lyfe.v1", **more):
        self.page.goto(BASE + "/robots.txt")
        self.page.evaluate("([k,v])=>localStorage.setItem(k,v)", [key, raw if raw is not None else json.dumps(data)])
        for k, v in more.items():
            self.page.evaluate("([k,v])=>localStorage.setItem(k,v)", [k.replace("__", "."), json.dumps(v)])

    def stored(self, key="lyfe.v1", page=None):
        return (page or self.page).evaluate("k=>JSON.parse(localStorage.getItem(k))", key)

    def add(self, text, page=None):
        page = page or self.page
        page.fill("#capture-input", text)
        page.press("#capture-input", "Enter")

    def task(self, title, key="lyfe.v1"):
        return next((t for t in self.stored(key)["tasks"] if t["title"] == title), None)

    def until(self, script):
        """Poll by hand: the page's security policy rightly blocks eval."""
        for _ in range(120):
            if self.page.evaluate(script):
                return
            self.page.wait_for_timeout(50)
        raise AssertionError("never true: " + script)

    def text(self, where="#main"):
        # textContent, because innerText leaves out rows that are not painted yet
        return self.page.text_content(where)

    def signed(self, account=None, local=None, agreed=None):
        self.page.goto(BASE + "/robots.txt")
        self.page.evaluate("""([token,account,local,agreed])=>{localStorage.setItem(token,JSON.stringify({access_token:'x',user:{id:'u1'}}));
          if(account)localStorage.setItem('fake.account',JSON.stringify(account));if(local)localStorage.setItem('lyfe.cloud.u1',JSON.stringify(local));if(agreed)localStorage.setItem('lyfe.sync.u1',JSON.stringify(agreed))}""",
                           [TOKEN, account, local, agreed])


def work(*titles, rev=1, saved=1000, **more):
    return {"rev": rev, "savedAt": saved, "settings": {"onboarded": True, "name": "T"},
            "tasks": [{"id": t.lower(), "title": t, "status": "open", "due": None, "createdAt": 1} for t in titles], **more}


TESTS = []


def test(fn):
    TESTS.append(fn)
    return fn


@test
def first_visit_add_edit_finish_delete_undo(new):
    me = new()
    me.open()
    assert "Write down one thing" in me.text()
    assert me.page.inner_text("#save-state") == "Saved on this device"
    me.page.keyboard.press("n")
    me.page.keyboard.type("Call mum tomorrow 6pm")
    assert "Tomorrow, 6 pm" in me.page.inner_text("#capture-read")
    me.page.keyboard.press("Enter")
    t = me.task("Call mum")
    assert t["due"] == iso(1) and t["dueTime"] == "18:00" and t["status"] == "open"
    assert "Call mum" in me.text("#plan-next")
    me.add("Buy milk")
    assert me.task("Buy milk")["due"] == iso(), "on Today, something with no date is for today"
    me.page.click("#plan-now .task-main")
    me.page.fill("[data-form=task] [name=title]", "Buy oat milk")
    me.page.fill("[data-form=task] [name=notes]", "2 litres")
    me.page.click("[data-form=task] button[type=submit]")
    assert me.task("Buy oat milk")["notes"] == "2 litres"
    me.page.click("#plan-now .check")
    assert me.task("Buy oat milk")["status"] == "done"
    me.page.click(".toast >> text=Undo")
    assert me.task("Buy oat milk")["status"] == "open"
    me.page.hover("#plan-now .task")
    me.page.click("#plan-now [data-action=delete-task]")
    assert me.task("Buy oat milk") is None
    me.page.keyboard.press("Control+z")
    assert me.task("Buy oat milk")["notes"] == "2 litres"
    me.page.reload()
    me.page.wait_for_selector("#plan-now")
    assert "Buy oat milk" in me.text() and "Call mum" in me.text()


@test
def notes_save_as_you_type(new):
    me = new()
    me.open("notes")
    me.page.click("[data-action=new-pad]")
    me.page.keyboard.type("Trip")
    me.page.fill("#pad-body", "Pack the tent")
    me.page.reload()            # no pause: the last words must survive
    me.page.wait_for_selector(".pad-row")
    assert me.stored()["notes"][0]["body"] == "Pack the tent"
    me.page.click(".pad-row")
    assert me.page.input_value("#pad-body") == "Pack the tent"
    me.page.click("[data-action=delete-pad]")
    assert me.stored()["notes"] == []
    me.page.click(".toast >> text=Undo")
    assert me.stored()["notes"][0]["title"] == "Trip"
    me.add("note: ideas for the garden")
    assert me.stored()["notes"][0]["title"] == "ideas for the garden"
    me.page.click("[data-action=new-pad]")
    me.page.click("#nav [data-tab=today]")
    assert len(me.stored()["notes"]) == 2, "an empty note is not kept"


@test
def photos_in_notes(new):
    me = new()
    me.open("notes")
    me.page.click("[data-action=new-pad]")
    me.page.fill("#pad-title", "Receipt")
    me.page.set_input_files("#pad-img-input", [str(ROOT / "lyfe/icon-192.png"), str(ROOT / "lyfe/README.md")])
    me.page.click(".pad-thumb")
    me.page.click("[data-action=delete-img]")
    assert me.stored()["notes"][0]["images"] == []
    me.page.click(".toast >> text=Undo")
    assert me.stored()["notes"][0]["images"][0]["data"].startswith("data:image/jpeg;base64,")
    me.page.reload()
    me.page.click(".pad-row")
    assert me.page.eval_on_selector(".pad-thumb img", "i=>i.decode().then(()=>i.naturalWidth)") == 192


@test
def calendar_event_and_follow_up(new):
    me = new()
    me.open("calendar")
    me.add("Dentist tomorrow 3pm to 4pm")
    e = me.task("Dentist")
    assert e["kind"] == "event" and e["endTime"] == "16:00"
    me.page.click(f'.cal-day[data-day="{iso(1)}"]')
    assert "3 pm to 4 pm" in me.text(".cal-agenda")
    me.page.focus('.cal-day[aria-pressed="true"]')
    me.page.keyboard.press("ArrowRight")
    assert me.page.evaluate("document.activeElement.dataset.day") == iso(2)
    me.add("Follow up with Priya about the contract")
    book = me.stored("lyfe.people.1.lyfe.v1")["people"]
    assert book[0]["name"] == "Priya" and book[0]["note"] == "the contract" and book[0]["date"] == iso(2)
    me.page.goto(BASE + "/lyfe/people.html#notifications")
    me.page.wait_for_selector("#people >> text=Priya")
    me.seed({"people": [dict(book[0], date=iso())]}, key="lyfe.people.1.lyfe.v1")
    me.open()
    me.page.click("[data-action=person-done]")
    assert me.stored("lyfe.people.1.lyfe.v1")["people"][0]["date"] == ""
    me.page.click(".toast >> text=Undo")
    assert me.stored("lyfe.people.1.lyfe.v1")["people"][0]["date"] == iso()


@test
def repeating_task(new):
    me = new()
    me.open()
    me.add("Water plants every day")
    me.page.click("#plan-now .check")
    tasks = me.stored()["tasks"]
    assert [(t["status"], t["due"]) for t in tasks] == [("done", iso()), ("open", iso(1))]
    me.page.click(".toast >> text=Undo")
    tasks = me.stored()["tasks"]
    assert [(t["status"], t["due"]) for t in tasks] == [("open", iso())]


@test
def ambiguous_dates_can_be_changed(new):
    me = new()
    me.open()
    me.page.fill("#capture-input", "pay fees 3/4/2027")
    assert "3 Apr 2027" in me.page.inner_text("#capture-read")
    me.page.click("[data-capture=pick]")
    assert "4 Mar 2027" in me.page.inner_text("#capture-read .chip:first-child")
    me.page.press("#capture-input", "Enter")
    assert me.task("pay fees")["due"] == "2027-03-04"
    assert me.stored()["settings"]["dateOrder"] == "mdy"
    me.page.fill("#capture-input", "read Friday Freeman tomorrow")
    me.page.click("[data-capture=plain]")
    me.page.press("#capture-input", "Enter")
    assert me.task("read Friday Freeman tomorrow")["due"] is None


@test
def snooze_and_reorder(new):
    me = new()
    me.seed(work("A", "B", "C"))
    me.page.evaluate("d=>{const o=JSON.parse(localStorage.getItem('lyfe.v1'));o.tasks.forEach(t=>t.due=d);localStorage.setItem('lyfe.v1',JSON.stringify(o))}", iso())
    me.open()
    order = lambda: me.page.eval_on_selector_all("#plan-now .task-title", "x=>x.map(e=>e.textContent).join('')")
    assert order() == "ABC"
    me.page.focus('#plan-now .task[data-id=c] .task-main')
    me.page.keyboard.press("Alt+ArrowUp")
    me.page.keyboard.press("Alt+ArrowUp")
    assert order() == "CAB" and me.page.evaluate("document.activeElement.closest('.task').dataset.id") == "c"
    me.page.hover("#plan-now .task[data-id=b]")
    grip = me.page.locator("#plan-now .task[data-id=b] .grip").bounding_box()
    me.page.mouse.move(grip["x"] + 8, grip["y"] + 10)
    me.page.mouse.down()
    me.page.mouse.move(grip["x"] + 8, grip["y"] - 140, steps=6)
    me.page.mouse.up()
    assert order() == "BCA"
    me.page.reload()
    me.page.wait_for_selector("#plan-now")
    assert order() == "BCA"
    me.page.focus('#plan-now .task[data-id=b] .task-main')
    me.page.keyboard.press("s")
    me.page.click('#lyfe-menu >> text=Tomorrow')
    assert me.task("B")["due"] == iso(1)
    me.page.keyboard.press("Control+z")
    assert me.task("B")["due"] == iso() and order() == "BCA"


@test
def search_finds_everything(new):
    me = new()
    me.seed(work("Paint fence", notes=[{"id": "n", "title": "", "body": "blue paint for the fence", "createdAt": 1, "updatedAt": 1}]),
            **{"lyfe__people__1__lyfe__v1": {"people": [{"id": "p", "name": "Fern Painter", "note": "", "date": ""}]}})
    me.open()
    me.page.keyboard.press("/")
    me.page.fill("#cmd-input", "paint fence")
    found = me.page.inner_text("#cmd-results")
    assert "Paint fence" in found and "blue paint" in found
    me.page.fill("#cmd-input", "fern")
    assert "Fern Painter" in me.page.inner_text("#cmd-results")
    me.page.fill("#cmd-input", "paint fence")
    me.page.press("#cmd-input", "Enter")
    assert me.page.input_value("[data-form=task] [name=title]") == "Paint fence"
    me.page.keyboard.press("Escape")
    assert me.page.locator(".overlay").count() == 0


@test
def settings_apply_and_stay(new):
    me = new()
    me.open()
    me.page.click("[data-action=settings]")
    me.page.select_option("[name=theme]", "dark")
    assert me.page.evaluate("document.documentElement.dataset.theme") == "dark"
    me.page.fill("[name=name]", "Asha")
    me.page.click("[data-form=settings] button[type=submit]")
    me.page.reload()
    me.page.wait_for_selector("h1 >> text=Asha")
    assert me.page.evaluate("document.documentElement.dataset.theme") == "dark"


@test
def backup_and_restore(new):
    me = new()
    me.seed(work("One", "Two", notes=[{"id": "n", "title": "Note", "body": "words", "createdAt": 1, "updatedAt": 1}]),
            **{"lyfe__people__1__lyfe__v1": {"people": [{"id": "p", "name": "Priya", "note": "x", "date": iso()}]},
               "sonne__aerodeck__drawing__1": [{"pen": "ink", "points": [[1, 2], [3, 4]]}]})
    me.open()
    me.page.click("[data-action=settings]")
    with me.page.expect_download() as d:
        me.page.click("[data-action=export]")
    path = str(Path(d.value.path()).with_suffix(".json"))
    Path(d.value.path()).rename(path)
    saved = json.loads(Path(path).read_text(encoding="utf8"))
    assert len(saved["tasks"]) == 2 and saved["contacts"][0]["name"] == "Priya"
    you = new()
    you.open()
    you.add("Mine")
    you.page.set_input_files("#importFile", path)
    you.page.click("[data-action=import-add]")
    assert sorted(t["title"] for t in you.stored()["tasks"]) == ["Mine", "One", "Two"]
    assert you.stored("lyfe.people.1.lyfe.v1")["people"][0]["name"] == "Priya"
    assert you.stored("sonne.aerodeck.drawing.1")[0]["points"][1] == [3, 4]
    you.page.click(".toast >> text=Undo")
    assert you.stored("sonne.aerodeck.drawing.1") is None
    assert [t["title"] for t in you.stored()["tasks"]] == ["Mine"] and you.stored("lyfe.people.1.lyfe.v1")["people"] == []
    you.page.set_input_files("#importFile", path)
    you.page.click("[data-action=import-replace]")
    same = you.stored()
    for key in ("tasks", "notes", "projects", "goals", "worklog", "education", "docs", "saved"):
        strip = lambda items: [{k: v for k, v in x.items() if k != "updatedAt"} for x in items]
        assert strip(same[key]) == strip(saved[key]), key
    bad = Path(path).with_name("not-a-backup.json")
    bad.write_text('{"hello":1}')
    you.page.set_input_files("#importFile", str(bad))
    you.page.wait_for_selector(".toast >> text=not a Lyfe backup")
    assert len(you.stored()["tasks"]) == 2


@test
def older_saves_open_unchanged(new):
    me = new()
    old = work("Old", rev=7, chat=[{"id": "c", "role": "user", "text": "hi", "ts": 1}], threads=[[{"id": "t", "role": "user", "text": "yo", "ts": 1}]],
               worklog=[{"id": "w", "date": "2026-01-01", "text": "did it", "hours": 2, "createdAt": 1}],
               goals=[{"id": "g", "title": "G", "why": "", "horizon": None, "status": "active", "milestones": [{"id": "m", "text": "s", "done": True}], "createdAt": 1}],
               futureField={"kept": True})
    old["settings"].update(theme="day", sound=False)
    me.seed(old)
    me.open("tasks")
    me.add("New one")
    now = me.stored()
    for key in ("chat", "threads", "worklog", "goals", "futureField"):
        assert now[key] == old[key], key
    assert now["settings"]["theme"] == "light" and now["settings"]["alarmSound"] is False
    assert json.dumps(now).startswith('{"rev"') and [t["title"] for t in now["tasks"]] == ["Old", "New one"]


@test
def damaged_save_is_kept(new):
    me = new()
    raw = '{"rev":0,"tasks":[{"id":"a","title":"ONLY COPY"}'
    me.seed(raw=raw)
    me.open()
    me.page.click(".overlay [data-action=modal-close], .modal-head .icon-btn")
    me.add("after")
    assert me.page.evaluate("localStorage.getItem('lyfe.v1.damaged')") == raw
    assert me.task("after")


@test
def bad_values_do_not_blank_the_app(new):
    me = new()
    me.seed({"rev": 1, "tasks": [{"id": "a", "title": "x", "due": "soon", "status": "open"}, {"title": 5}, {"id": "a", "title": "twin"}, None, "junk"],
             "notes": [{"id": "n", "title": None, "body": 4, "images": [{"id": "i", "data": 'x" onerror="window.pwned=1'}]}], "goals": [{"milestones": "no"}], "settings": {"name": None}})
    for view in ("today", "calendar", "tasks", "projects", "goals", "work", "education", "notes", "docs", "saved", "profile", "aero"):
        me.open(view)
        assert me.text().strip(), view
    me.open("notes")
    me.page.click(".pad-row")
    me.page.wait_for_timeout(200)
    assert not me.page.evaluate("window.pwned")
    me.add("ok")
    tasks = me.stored()["tasks"]
    assert len({t["id"] for t in tasks}) == 4 and tasks[0]["notes"] == "Due: soon"


@test
def two_tabs_keep_both_changes(new):
    me = new()
    me.seed(work("Shared", "Gone"))
    me.open("tasks")
    # the other tab's save arrives without a storage event, as when this one was frozen
    me.page.evaluate("""()=>{const o=JSON.parse(localStorage.getItem('lyfe.v1'));o.rev+=5;o.tasks=o.tasks.filter(t=>t.id!=='gone');
      o.tasks.push({id:'z',title:'Other tab',status:'open',due:null,createdAt:2});localStorage.setItem('lyfe.v1',JSON.stringify(o))}""")
    me.add("This tab")
    assert sorted(t["title"] for t in me.stored()["tasks"]) == ["Other tab", "Shared", "This tab"]
    second = me.tab()
    me.open("tasks", second)
    me.add("From second", second)
    me.page.wait_for_selector("text=From second")


@test
def full_storage_is_not_silent(new):
    me = new()
    me.open()
    me.add("safe")
    me.page.evaluate("()=>{let i=0;for(const n of [1e6,1e4,40]){const s='x'.repeat(n);try{for(;;)localStorage.setItem('fill'+i++,s)}catch(e){}}}")
    me.add("unsaved " + "y" * 300)
    me.page.wait_for_selector("#save-problem")
    assert me.page.inner_text("#save-state") == "Not saved"
    me.page.wait_for_timeout(3500)
    assert me.page.is_visible("#save-problem")
    me.page.evaluate("Object.keys(localStorage).filter(k=>k.startsWith('fill')).forEach(k=>localStorage.removeItem(k))")
    me.add("again")
    assert me.page.locator("#save-problem").count() == 0 and me.stored()["tasks"][1]["title"].startswith("unsaved")


@test
def account_opens_offline_and_syncs_later(new):
    me = new()
    local = work("Mine", rev=5)
    me.signed({"user_id": "u1", "rev": 5, "data": local}, local)
    me.open("tasks")
    me.page.wait_for_selector("#save-state >> text=Saved to your account")
    me.context.set_offline(True)
    me.page.evaluate("dispatchEvent(new Event('offline'))")
    me.add("Written offline")
    me.page.wait_for_selector("#save-state >> text=Offline. Saved here, will sync")
    assert len(me.stored("fake.account")["data"]["tasks"]) == 1
    me.context.set_offline(False)
    me.page.wait_for_selector("#save-state >> text=Saved to your account")
    assert [t["title"] for t in me.stored("fake.account")["data"]["tasks"]] == ["Mine", "Written offline"]


@test
def offline_work_survives_the_next_open(new):
    me = new()
    me.signed({"user_id": "u1", "rev": 5, "data": work("Old", rev=5)}, work("Old", "Written offline", rev=8, saved=2000))
    me.open("tasks")
    me.page.wait_for_selector("#save-state >> text=Saved to your account")
    assert "Written offline" in json.dumps(me.stored("fake.account")) and "Written offline" in me.text()


@test
def two_devices_do_not_erase_each_other(new):
    me = new()
    base = work("Old", "Delete me", rev=5)
    me.signed({"user_id": "u1", "rev": 5, "data": base}, base)
    me.open("tasks")
    me.page.wait_for_selector("#save-state >> text=Saved to your account")
    # meanwhile, elsewhere: one added, one deleted
    me.page.evaluate("""()=>{const r=JSON.parse(localStorage.getItem('fake.account'));r.rev+=4;r.data.tasks=r.data.tasks.filter(t=>t.id!=='delete me');
      r.data.tasks.push({id:'o',title:'Other device',status:'open',due:null,createdAt:3});localStorage.setItem('fake.account',JSON.stringify(r))}""")
    me.add("This device")
    me.until("JSON.parse(localStorage.getItem('fake.account')).data.tasks.length===3")
    me.page.wait_for_selector("#save-state >> text=Saved to your account")
    for where in (me.stored("fake.account")["data"], me.stored("lyfe.cloud.u1")):
        assert sorted(t["title"] for t in where["tasks"]) == ["Old", "Other device", "This device"]


@test
def guest_work_can_move_into_an_account(new):
    me = new()
    me.open()
    me.add("Guest task")
    me.signed(None)
    me.page.goto(BASE + "/lyfe/?signin=1")
    me.page.click("[data-action=guest-bring]")
    me.until("JSON.parse(localStorage.getItem('fake.account'))?.data.tasks.length===1")
    assert me.stored()["tasks"][0]["title"] == "Guest task", "the guest copy stays"
    me.page.wait_for_selector("#save-state >> text=Saved to your account")
    me.page.click("[data-action=settings]")
    me.page.click("[data-action=sign-out]")
    me.page.click("[data-action=confirm-yes]")
    me.page.wait_for_selector("#save-state >> text=Saved on this device")
    assert me.stored("lyfe.cloud.u1") is None and "Guest task" in me.text()


@test
def reminder_rings_and_stops(new):
    me = new()
    me.seed({"rev": 1, "tasks": [{"id": "r", "title": "Take pills", "status": "open", "due": iso(-1), "dueTime": "09:00", "important": True}]})
    me.open()
    me.page.wait_for_selector("#alarm-fx")
    me.page.click("[data-action=alarm-ack]")
    assert me.page.locator("#alarm-fx").count() == 0
    me.page.reload()
    me.page.wait_for_selector("#plan-overdue")
    assert me.page.locator("#alarm-fx").count() == 0


@test
def aero_opens_inside_lyfe(new):
    me = new()
    me.open()
    assert not me.page.evaluate("!!window.AeroReview"), "Aero is only loaded when it is opened"
    me.page.click("#nav [data-tab=sol]")
    me.page.fill("#sol-input", "Remind me to call the bank tomorrow at 11am")
    me.page.press("#sol-input", "Enter")
    me.page.wait_for_selector("[data-aero=accept]")
    assert me.stored()["tasks"] == [], "nothing changes before it is accepted"
    me.page.click("[data-aero=accept]")
    t = me.stored()["tasks"][0]
    assert t["due"] == iso(1) and t["dueTime"] == "11:00" and t["important"]
    me.page.click("#nav [data-tab=tracking]")
    assert "bank" in me.text()
    # from search, before Aero has ever been opened
    you = new()
    you.open()
    you.page.keyboard.press("/")
    you.page.fill("#cmd-input", "plan my day")
    you.page.click("#cmd-results >> text=Ask Aero")
    you.page.wait_for_selector("#chat-log .msg.sol")


@test
def opens_without_a_connection(new):
    me = new(installed=True)
    me.open()
    me.add("Before the train")
    me.page.evaluate("navigator.serviceWorker.ready.then(()=>new Promise(r=>navigator.serviceWorker.controller?r():navigator.serviceWorker.addEventListener('controllerchange',r)))")
    me.context.set_offline(True)
    me.page.reload()
    me.page.wait_for_selector("text=Before the train")
    me.add("In the tunnel tomorrow 9am")
    for view in ("calendar", "tasks", "notes", "aero"):
        me.open(view)
    me.page.wait_for_selector("#sol-input")
    me.page.goto(BASE + "/lyfe/people.html")
    me.page.click("#new:enabled")
    me.page.keyboard.press("Escape")
    me.page.goto(BASE + "/lyfe/?add=1")
    assert me.page.evaluate("document.activeElement.id") == "capture-input"
    assert "In the tunnel" in me.text()
    broken = me.page.evaluate("[...document.images].filter(i=>i.complete&&!i.naturalWidth).map(i=>i.src)")
    assert not broken, broken
    me.context.set_offline(False)


@test
def people_page(new):
    for size in ({}, dict(width=390, height=844, has_touch=True, is_mobile=True)):
        me = new(**size)
        me.page.goto(BASE + "/lyfe/people.html")
        for name, day in (("Priya Nair", iso()), ("Tom Okafor with a rather long name for a phone", ""), ("Lena", iso(9))):
            me.page.click("#new:enabled")
            me.page.fill("[name=name]", name)
            me.page.fill("[name=date]", day)
            me.page.fill("[name=note]", "A note that is long enough to wrap on a small screen, more than once")
            me.page.click("dialog .btn-primary")
        assert me.page.evaluate("Math.max(innerWidth,document.documentElement.scrollWidth)") == size.get("width", 1200)
        people = lambda: me.stored("lyfe.people.1.lyfe.v1")["people"]
        me.page.click('[aria-label="Done: Priya Nair"]')
        assert people()[0]["date"] == ""
        me.page.click("#notice button")
        assert people()[0]["date"] == iso()
        me.page.click('[aria-label="Edit: Lena"]')
        me.page.click("#delete")
        assert len(people()) == 2
        me.page.click("#notice button")
        assert len(people()) == 3
        me.page.goto(BASE + "/lyfe/people.html#due")
        assert me.page.locator("#people .task").count() == 1
        me.page.click("text=Make a task")
        assert me.page.input_value("[data-form=task] [name=title]") == "Follow up with Priya Nair"
        me.page.goto(BASE + "/lyfe/people.html")
        me.page.click("#nav >> text=Calendar")
        me.page.wait_for_selector(".cal-grid")
        assert me.page.url.endswith("/lyfe/#/calendar")


@test
def account_people_open_offline(new):
    me = new()
    me.signed(None, work("x"))
    me.seed({"people": [{"id": "p", "name": "Account person"}]}, key="lyfe.people.1.lyfe.cloud.u1")
    me.page.goto(BASE + "/lyfe/people.html")
    me.page.wait_for_selector("text=Account person")


@test
def phone_layout(new):
    me = new(width=390, height=844, has_touch=True, is_mobile=True)
    me.seed(work("A long task title that needs more than one line on a small phone screen", "B"))
    for view in ("today", "calendar", "tasks", "projects", "goals", "work", "education", "notes", "docs", "saved", "profile", "aero"):
        me.open(view)
        me.page.wait_for_selector("#sol-input" if view == "aero" else "#main > *")
        assert me.page.evaluate("Math.max(innerWidth,document.documentElement.scrollWidth)") == 390, view
        small = me.page.eval_on_selector_all("#app button, #app a[href]", """els=>els.filter(e=>{const r=e.getBoundingClientRect();return r.width&&!e.closest('.cap-panel')&&(r.height<28||r.width<24)}).map(e=>e.outerHTML.slice(0,90))""")
        assert not small, (view, small)


def main():
    wanted = sys.argv[1] if len(sys.argv) > 1 else ""
    failed = []
    with sync_playwright() as p:
        path = os.environ.get("CHROMIUM_PATH")
        browser = p.chromium.launch(headless=True, **({"executable_path": path} if path else {"channel": "chrome"}))
        for fn in TESTS:
            if wanted not in fn.__name__:
                continue
            people = []

            def new(**options):
                people.append(Lyfe(browser, **options))
                return people[-1]

            try:
                fn(new)
                errors = [e for person in people for e in person.errors]
                assert not errors, errors
                print("pass", fn.__name__.replace("_", " "), flush=True)
            except Exception:
                failed.append(fn.__name__)
                print("FAIL", fn.__name__.replace("_", " "), flush=True)
                traceback.print_exc(limit=-2)
                for person in people:
                    if person.errors:
                        print("  page errors:", person.errors[:4])
            for person in people:
                person.context.close()
        browser.close()
    server.shutdown()
    print("all passed" if not failed else f"{len(failed)} failed: {', '.join(failed)}")
    return bool(failed)


if __name__ == "__main__":
    sys.exit(main())
