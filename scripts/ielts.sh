#!/bin/sh
# sechan-ielts 읽기/쓰기 도우미 (Supabase board_state, id='ielts')
#
#   ./scripts/ielts.sh get                → data + updated_at (JSON)
#   ./scripts/ielts.sh data               → data만 보기 좋게 (JSON)
#   ./scripts/ielts.sh put FILE.json      → FILE.json(data 객체)을 그대로 저장
#   ./scripts/ielts.sh patch FILE.json    → items·vocab·mocks·memo·routine·settings·deleted만 id 기준 병합
#   ./scripts/ielts.sh summary            → 영역별 기록·미복습·모의고사 요약(텍스트)
#   ./scripts/ielts.sh vocab              → 어휘 목록(텍스트)
#   ./scripts/ielts.sh items [AREA]       → 기록 목록(텍스트, AREA=all|listening|speaking|reading|writing)
#
# 접속 정보는 저장소에 올리지 않는 sechan-ielts/.supabase.json 에서 읽습니다.
set -e
DIR=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
CFG="$DIR/.supabase.json"
[ -f "$CFG" ] || { echo '{"error":"missing .supabase.json"}'; exit 1; }

URL=$(python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['url'])" "$CFG")
KEY=$(python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['publishable_key'])" "$CFG")
ROW=$(python3 -c "import json,sys;print(json.load(open(sys.argv[1])).get('row_id','ielts'))" "$CFG")

H1="apikey: $KEY"
H2="Authorization: Bearer $KEY"

get_raw() {
  curl -s "$URL/rest/v1/board_state?id=eq.$ROW&select=data,updated_at" -H "$H1" -H "$H2"
}

case "$1" in
  get)
    get_raw
    ;;
  data)
    get_raw | python3 -c "import json,sys; rows=json.load(sys.stdin); print(json.dumps(rows[0]['data'] if rows else {}, ensure_ascii=False, indent=2))"
    ;;
  put)
    SRC="$2"
    [ -f "$SRC" ] || { echo '{"error":"usage: ielts.sh put FILE.json"}'; exit 1; }
    BODY=$(python3 - "$SRC" "$ROW" <<'PY'
import json, sys, datetime
data = json.load(open(sys.argv[1]))
if not isinstance(data, dict):
    raise SystemExit('{"error":"data must be a JSON object"}')
now = datetime.datetime.now(datetime.timezone.utc).isoformat().replace('+00:00', 'Z')
data['savedAt'] = now
print(json.dumps({"id": sys.argv[2], "data": data, "updated_at": now}, ensure_ascii=False))
PY
)
    curl -s -o /dev/null -w '{"status":%{http_code}}\n' -X POST "$URL/rest/v1/board_state" \
      -H "$H1" -H "$H2" -H "Content-Type: application/json" \
      -H "Prefer: resolution=merge-duplicates,return=minimal" \
      --data-binary "$BODY"
    ;;
  patch)
    SRC="$2"
    [ -f "$SRC" ] || { echo '{"error":"usage: ielts.sh patch FILE.json"}'; exit 1; }
    get_raw > "$DIR/scripts/.ielts_cur.json"
    python3 - "$SRC" "$ROW" "$DIR/scripts/.ielts_cur.json" <<'PY' > "$DIR/scripts/.ielts_body.json"
import json, sys, datetime

patch = json.load(open(sys.argv[1]))
if not isinstance(patch, dict):
    raise SystemExit('{"error":"patch must be a JSON object"}')
rows = json.load(open(sys.argv[3]))
data = (rows[0]['data'] if rows else {}) or {}
now = datetime.datetime.now(datetime.timezone.utc).isoformat().replace('+00:00', 'Z')

AREAS = ('listening', 'speaking', 'reading', 'writing')
KINDS = ('wrong', 'correction', 'feedback', 'note')

def ts(v):
    v = v or ''
    try:
        return datetime.datetime.fromisoformat(str(v).replace('Z', '+00:00')).timestamp()
    except Exception:
        return float('-inf') if not v else 0.0

def norm_area(a):
    a = str(a or '').strip().lower()
    return a if a in AREAS else 'listening'

def norm_item(x):
    if not isinstance(x, dict):
        return None
    return {
        'id': str(x.get('id') or ''),
        'area': norm_area(x.get('area')),
        'kind': x.get('kind') if x.get('kind') in KINDS else 'note',
        'title': str(x.get('title') or ''),
        'q': str(x.get('q') or ''),
        'mine': str(x.get('mine') or ''),
        'correct': str(x.get('correct') or ''),
        'explain': str(x.get('explain') or ''),
        'tags': [str(t).strip() for t in (x.get('tags') or []) if str(t).strip()][:12],
        'mins': int(x.get('mins') or 0),
        'at': str(x.get('at') or now),
        'done': bool(x.get('done')),
        'doneAt': str(x['doneAt']) if x.get('doneAt') else None,
        'source': str(x.get('source') or ''),
    }

def norm_vocab(x):
    if not isinstance(x, dict) or not str(x.get('word') or '').strip():
        return None
    return {
        'id': str(x.get('id') or ''),
        'word': str(x.get('word')).strip(),
        'meaning': str(x.get('meaning') or ''),
        'example': str(x.get('example') or ''),
        'area': norm_area(x.get('area')),
        'at': str(x.get('at') or now),
        'done': bool(x.get('done')),
        'doneAt': str(x['doneAt']) if x.get('doneAt') else None,
    }

def overall(m):
    xs = [m.get(k) or 0 for k in ('listening', 'reading', 'writing', 'speaking')]
    xs = [float(v) for v in xs if v]
    if len(xs) < 4:
        return 0.0
    return round(sum(xs) / 4 * 2) / 2

def norm_mock(x):
    if not isinstance(x, dict):
        return None
    m = {
        'id': str(x.get('id') or ''),
        'date': str(x.get('date') or now[:10]),
        'listening': float(x.get('listening') or 0),
        'reading': float(x.get('reading') or 0),
        'writing': float(x.get('writing') or 0),
        'speaking': float(x.get('speaking') or 0),
        'note': str(x.get('note') or ''),
        'at': str(x.get('at') or now),
    }
    m['overall'] = overall(m)
    return m

def merge_done(old, new):
    od, nd = old.get('doneAt'), new.get('doneAt')
    if od and nd:
        w = old if ts(od) > ts(nd) else new
    elif od:
        w = old
    elif nd:
        w = new
    else:
        return bool(old.get('done') or new.get('done')), None
    return bool(w.get('done')), w.get('doneAt')

def merge_list(cur, incoming, norm):
    out, idx = [], {}
    for x in cur or []:
        n = norm(x)
        if not n:
            continue
        if not n['id']:
            continue
        idx[n['id']] = len(out)
        out.append(n)
    added = 0
    for x in incoming or []:
        n = norm(x)
        if not n:
            continue
        if not n['id']:
            continue
        j = idx.get(n['id'])
        if j is None:
            idx[n['id']] = len(out)
            out.append(n)
            added += 1
        else:
            old = out[j]
            base = n if ts(n.get('at')) >= ts(old.get('at')) else old
            m = dict(old)
            m.update({k: v for k, v in base.items() if v not in (None, '')})
            if 'done' in old or 'done' in n:
                d, at = merge_done(old, n)
                m['done'] = d
                m['doneAt'] = at
            m['id'] = n['id']
            out[j] = m
    return out, added

out = dict(data)
deleted = dict(out.get('deleted') or {})
deleted.update(patch.get('deleted') or {})

items, a1 = merge_list(out.get('items') or [], patch.get('items') or [], norm_item)
vocab, a2 = merge_list(out.get('vocab') or [], patch.get('vocab') or [], norm_vocab)
mocks, a3 = merge_list(out.get('mocks') or [], patch.get('mocks') or [], norm_mock)

items = [x for x in items if not (deleted.get(x['id']) and ts(deleted[x['id']]) >= ts(x.get('at')))]
vocab = [x for x in vocab if not (deleted.get(x['id']) and ts(deleted[x['id']]) >= ts(x.get('at')))]
mocks = [x for x in mocks if not (deleted.get(x['id']) and ts(deleted[x['id']]) >= ts(x.get('at')))]

out['items'] = sorted(items, key=lambda x: ts(x.get('at')), reverse=True)[:1000]
out['vocab'] = sorted(vocab, key=lambda x: ts(x.get('at')), reverse=True)[:2000]
out['mocks'] = sorted(mocks, key=lambda x: (x.get('date') or '', ts(x.get('at'))), reverse=True)[:200]
out['deleted'] = deleted

if 'rooms' in patch:
    rooms = list(out.get('rooms') or [])
    for r in patch.get('rooms') or []:
        if isinstance(r, dict) and r.get('url') and not any((x.get('url') == r['url']) for x in rooms):
            rooms.append(r)
    out['rooms'] = rooms

if isinstance(patch.get('memo'), dict):
    cur = out.get('memo') or {}
    inc = patch['memo']
    cur_at, inc_at = ts(cur.get('updatedAt')), ts(inc.get('updatedAt'))
    if inc_at >= cur_at:
        out['memo'] = {'text': str(inc.get('text') or ''), 'updatedAt': inc.get('updatedAt') or now}

if isinstance(patch.get('settings'), dict):
    cur = out.get('settings') or {}
    inc = patch['settings']
    if ts(inc.get('updatedAt')) >= ts(cur.get('updatedAt')):
        out['settings'] = dict(cur, **inc)

if isinstance(patch.get('routine'), dict):
    cur = out.get('routine') or {}
    for d, day in patch['routine'].items():
        if isinstance(day, dict):
            cur[d] = dict(cur.get(d) or {}, **day)
    out['routine'] = cur

out['savedAt'] = now
print(json.dumps({"id": sys.argv[2], "data": out, "updated_at": now}, ensure_ascii=False))
PY
    curl -s -o /dev/null -w '{"status":%{http_code}}\n' -X POST "$URL/rest/v1/board_state" \
      -H "$H1" -H "$H2" -H "Content-Type: application/json" \
      -H "Prefer: resolution=merge-duplicates,return=minimal" \
      --data-binary @"$DIR/scripts/.ielts_body.json"
    rm -f "$DIR/scripts/.ielts_cur.json" "$DIR/scripts/.ielts_body.json"
    ;;
  summary)
    get_raw | python3 -c "
import json,sys
rows=json.load(sys.stdin)
d=(rows[0]['data'] if rows else {}) or {}
items=d.get('items') or []
vocab=d.get('vocab') or []
mocks=d.get('mocks') or []
s=d.get('settings') or {}
print('목표 Overall', s.get('target', 7), '· 시험일', s.get('examDate') or '(미정)')
for a in ('listening','speaking','reading','writing'):
    xs=[x for x in items if x.get('area')==a]
    print(f'{a:10s} 기록 {len(xs):3d} · 미복습 {sum(1 for x in xs if not x.get(\"done\")):3d} · 어휘 {sum(1 for v in vocab if v.get(\"area\")==a)}')
print('모의고사', len(mocks), '회', ('· 최근 Overall ' + str(mocks[0].get('overall')) + ' (' + str(mocks[0].get('date')) + ')') if mocks else '')
m=d.get('memo') or {}
print('자유 메모', len(m.get('text') or ''), '자')
"
    ;;
  vocab)
    get_raw | python3 -c "
import json,sys
rows=json.load(sys.stdin)
d=(rows[0]['data'] if rows else {}) or {}
v=d.get('vocab') or []
if not v: print('어휘 없음')
for x in v:
    print(('[x]' if x.get('done') else '[ ]'), x.get('word'), '—', x.get('meaning',''), '(' + str(x.get('area','')) + ')')
"
    ;;
  items)
    AREAQ="${2:-all}"
    get_raw | python3 -c "
import json,sys
rows=json.load(sys.stdin)
d=(rows[0]['data'] if rows else {}) or {}
a=sys.argv[1]
xs=[x for x in (d.get('items') or []) if a=='all' or x.get('area')==a]
if not xs: print('기록 없음')
for x in xs:
    print(('[x]' if x.get('done') else '[ ]'), x.get('area'), '·', x.get('kind'), '·', (x.get('title') or x.get('q') or '')[:70], '·', x.get('at','')[:16])
" "$AREAQ"
    ;;
  *)
    echo "usage: ielts.sh get | data | put FILE.json | patch FILE.json | summary | vocab | items [AREA]"
    exit 1
    ;;
esac
