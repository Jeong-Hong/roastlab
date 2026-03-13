---
description: Git 브랜치 생성, 커밋, 푸시 워크플로우
---

# Git Push 워크플로우

기능/수정 작업의 전체 Git 흐름을 안내한다.
자동으로 작업 시작 시 적용되며, `/git-push`로 수동 호출도 가능하다.

## 전체 흐름

```
기능 요청 → 코드 파악 → 중복 확인
  → 작업 필요 시: 브랜치 생성 → 작업 → 커밋 → 사용자 확인 → merge → push
  → 이미 존재 시: 사용자에게 알리고 확인
```

## 단계별 안내

// turbo-all

### 1. 현재 상태 확인

```powershell
git status
git branch
```

### 2. 기능 브랜치 생성

브랜치 이름 규칙: `{접두사}/{간단한-설명}`

| 접두사 | 용도 | 예시 |
|--------|------|------|
| feat | 새 기능 | feat/custom-bean-input |
| fix | 버그 수정 | fix/cost-calculation |
| refactor | 리팩토링 | refactor/api-structure |
| chore | 설정/기타 | chore/update-config |

```powershell
git checkout -b feat/기능설명
```

### 3. 작업 중 커밋

변경된 파일을 의미 단위로 커밋한다.

```powershell
git add 파일1 파일2
git commit -m "feat: 변경 내용 설명"
```

- 커밋 메시지: Conventional Commits (접두사 영어, 본문 한글)
- 백엔드/프론트엔드/DB 변경은 가능하면 분리 커밋

### 4. 사용자 확인 후 merge + push

사용자가 기능을 확인한 뒤 진행한다.

```powershell
git checkout main
git merge feat/기능설명
git push origin main
git branch -d feat/기능설명
```

### 5. 완료 확인

```powershell
git log --oneline -5
```
