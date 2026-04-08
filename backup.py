"""
DB 자동 백업 유틸리티
- 서버 시작 시 자동 백업
- 매일 지정 시각에 자동 백업 (백그라운드 스케줄러)
- 최근 MAX_BACKUPS개만 유지, 오래된 백업 자동 삭제
"""
import glob
import logging
import os
import shutil
import threading
import time
from datetime import datetime, timedelta

from config import settings as app_settings

logger = logging.getLogger("roastlab.backup")

DB_PATH = os.path.join(os.path.dirname(__file__), "roastlab.db")
BACKUP_DIR = os.path.join(os.path.dirname(__file__), app_settings.BACKUP_DIR)
MAX_BACKUPS = app_settings.MAX_BACKUPS
BACKUP_HOUR = app_settings.BACKUP_HOUR
BACKUP_MINUTE = app_settings.BACKUP_MINUTE


def create_backup() -> str | None:
    """
    현재 DB를 백업하고 백업 파일 경로를 반환.
    오래된 백업은 자동 삭제 (최근 MAX_BACKUPS개 유지).
    """
    if not os.path.exists(DB_PATH):
        return None

    os.makedirs(BACKUP_DIR, exist_ok=True)

    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    backup_path = os.path.join(BACKUP_DIR, f"roastlab_{timestamp}.db")
    shutil.copy2(DB_PATH, backup_path)

    # 오래된 백업 정리
    _cleanup_old_backups()

    return backup_path


def _cleanup_old_backups():
    """최근 MAX_BACKUPS개만 유지, 이전 파일 삭제"""
    backups = sorted(glob.glob(os.path.join(BACKUP_DIR, "roastlab_*.db")))
    while len(backups) > MAX_BACKUPS:
        oldest = backups.pop(0)
        try:
            os.remove(oldest)
        except OSError:
            pass


def list_backups() -> list[dict]:
    """백업 목록 반환"""
    if not os.path.exists(BACKUP_DIR):
        return []
    backups = sorted(glob.glob(os.path.join(BACKUP_DIR, "roastlab_*.db")), reverse=True)
    result = []
    for path in backups:
        stat = os.stat(path)
        result.append({
            "filename": os.path.basename(path),
            "size_mb": round(stat.st_size / 1024 / 1024, 2),
            "created": datetime.fromtimestamp(stat.st_mtime).isoformat(),
        })
    return result


# ── 매일 자동 백업 스케줄러 ──

def _seconds_until_next(hour: int, minute: int) -> float:
    """다음 지정 시각까지 남은 초(seconds)를 계산"""
    now = datetime.now()
    target = now.replace(hour=hour, minute=minute, second=0, microsecond=0)
    if target <= now:
        target += timedelta(days=1)
    return (target - now).total_seconds()


def _daily_backup_loop():
    """매일 지정 시각에 백업을 실행하는 무한 루프 (데몬 스레드)"""
    while True:
        wait_secs = _seconds_until_next(BACKUP_HOUR, BACKUP_MINUTE)
        time.sleep(wait_secs)
        try:
            path = create_backup()
            if path:
                logger.info(f"[백업] 일일 자동 백업 완료: {path}")
        except Exception as e:
            logger.error(f"[백업] 일일 자동 백업 실패: {e}")


def start_daily_backup_scheduler():
    """
    매일 자동 백업을 위한 백그라운드 데몬 스레드를 시작.
    서버 종료 시 자동으로 함께 종료됨.
    """
    t = threading.Thread(target=_daily_backup_loop, daemon=True)
    t.start()
    next_run = datetime.now() + timedelta(seconds=_seconds_until_next(BACKUP_HOUR, BACKUP_MINUTE))
    logger.info(f"[백업] 일일 자동 백업 스케줄러 시작 (매일 {BACKUP_HOUR:02d}:{BACKUP_MINUTE:02d}, 다음 실행: {next_run.strftime('%Y-%m-%d %H:%M')})")

