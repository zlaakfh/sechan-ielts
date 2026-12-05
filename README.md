# 🇦🇺 sechan IELTS — 세찬님 호주 이민 영어 공부방

호주 이민을 준비하는 **IELTS 4영역(리스닝·스피킹·리딩·라이팅) 전용 웹앱**입니다.
전공·코딩 공부방 [`sechan-study`](https://zlaakfh.github.io/sechan-study/)와 학습 방식이 달라 앱을 분리했습니다(2026-12-06).

- 주소: **https://zlaakfh.github.io/sechan-ielts/**
- 잠금: PIN `0823` (화면 잠금일 뿐, 저장소는 공개입니다 — 민감정보는 넣지 않습니다)
- 저장: Supabase `board_state` 행 **`id='ielts'`** (스터디 `id='study'` · 보드 `id='main'`과 분리)
- 연결 허브: 상단 `📚 세찬 스터디` · `📋 세찬 보드`

## 화면

| 탭 | 담는 것 |
| --- | --- |
| 🏠 홈 | 목표 band·시험일 D-day, 오늘의 루틴(4영역 체크), 제미나이 공부방 3곳, 오늘 복습·약점 태그, 최근 모의고사 요약 |
| 🎧 리스닝 | ① 리스닝·스피킹 방 바로 열기, 오답·메모, 소요 시간, 복습 완료 |
| 🗣️ 스피킹 | ① 방, Part 1/2/3 피드백·첨삭 카드, 복습 완료 |
| 📖 리딩 | ② 방, T/F/NG·빈칸 오답과 시간 기록, 복습 완료 |
| ✍️ 라이팅 | ③ Writing 방, Task 1/2 첨삭 Before→After, 복습 완료 |
| 📚 단어·메모 | 어휘·표현장(암기 체크), 모의고사 L/R/W/S 입력과 Overall 추이 그래프, 자유 메모장 |

## 제미나이 전용 공부방

| 방 | 링크 |
| --- | --- |
| ① 리스닝·스피킹 | https://gemini.google.com/app/62731dc305e22794 |
| ② 리딩 | https://gemini.google.com/app/5f16ee8f957a8c1c |
| ③ Writing | https://gemini.google.com/app/a56d7c099499bde9 |

## 구조

```
index.html          화면 골격(PIN 잠금 · 헤더 · 탭)
style.css           라이트/다크 테마 · 모바일 반응형
app.js              상태·Supabase 동기화·화면 렌더
config.js           공개(publishable) 키와 rowId='ielts'
scripts/ielts.sh    읽기/쓰기 도우미 (get·data·put·patch·summary·vocab·items)
```

### 데이터 한 행(`id='ielts'`)

```json
{
  "v": 1,
  "settings": { "target": 7, "examDate": "", "updatedAt": "..." },
  "rooms":    [ { "id": "gemini-ls", "area": "listening,speaking", "title": "리스닝 · 스피킹", "url": "..." } ],
  "items":    [ { "id": "iel-20261204-l01", "area": "listening", "kind": "wrong",
                  "title": "...", "q": "...", "mine": "...", "correct": "...", "explain": "...",
                  "tags": ["spelling"], "mins": 0, "at": "...", "done": false, "doneAt": null } ],
  "vocab":    [ { "id": "voc-en-suite", "word": "en suite", "meaning": "...", "example": "...", "area": "listening", "done": false } ],
  "mocks":    [ { "id": "mk-...", "date": "2026-12-20", "listening": 6.5, "reading": 6, "writing": 6, "speaking": 6.5, "overall": 6.5 } ],
  "memo":     { "text": "...", "updatedAt": "..." },
  "routine":  { "2026-12-07": { "listening": "2026-12-07T...", "writing": "..." } },
  "deleted":  { "it-...": "2026-12-06T..." },
  "savedAt":  "..."
}
```

- `kind`: `wrong`(오답) · `correction`(첨삭) · `feedback`(피드백) · `note`(메모)
- `area`: `listening` · `speaking` · `reading` · `writing`
- `deleted`는 삭제 tombstone입니다. 기기 간 병합(원격과 합치기)에서도 지운 기록이 되살아나지 않게 합니다.

### 명령줄

```sh
./scripts/ielts.sh get                 # data + updated_at
./scripts/ielts.sh summary             # 영역별 기록·미복습·모의고사 요약
./scripts/ielts.sh patch add.json      # items/vocab/mocks/memo/routine/settings 병합 저장
```

`patch`는 id 기준으로 병합하므로 `progress`·다른 영역 기록을 지우지 않습니다.

## 운영 규칙

- 수정 뒤 `index.html`의 `?v=`를 올려 폰 캐시에 옛 화면이 남지 않게 합니다.
- 옵시디언 `90_생활_프로젝트/40_호주/IELTS_영어/` 로 매일 23:30 `📚 스터디 옵시디언 일일 동기화`가 누적합니다.
- PIN `0823`은 화면 잠금일 뿐입니다. 계좌·전화번호·상세 주소·생년월일 같은 민감정보는 넣지 않습니다.
