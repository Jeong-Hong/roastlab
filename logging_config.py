"""
Centralized logging configuration for ROAST LAB.

Features:
- Console + rotating file output
- Structured format with timestamps
- Daily log rotation (30-day retention)
- Separate error log file
"""
import logging
import os
from logging.handlers import TimedRotatingFileHandler

LOG_DIR = os.path.join(os.path.dirname(__file__), "logs")
LOG_FORMAT = "%(asctime)s | %(levelname)-7s | %(name)s | %(message)s"
DATE_FORMAT = "%Y-%m-%d %H:%M:%S"


def setup_logging(level: str = "INFO") -> logging.Logger:
    """Configure application-wide logging with console + file handlers."""
    os.makedirs(LOG_DIR, exist_ok=True)

    root_logger = logging.getLogger()
    root_logger.setLevel(getattr(logging, level.upper(), logging.INFO))

    # Skip if already configured (prevent duplicate handlers on reload)
    if root_logger.handlers:
        return logging.getLogger("roastlab")

    formatter = logging.Formatter(LOG_FORMAT, datefmt=DATE_FORMAT)

    # Console handler
    console = logging.StreamHandler()
    console.setLevel(logging.INFO)
    console.setFormatter(formatter)
    root_logger.addHandler(console)

    # General log file (daily rotation, 30 days retention)
    general_file = TimedRotatingFileHandler(
        os.path.join(LOG_DIR, "app.log"),
        when="midnight",
        interval=1,
        backupCount=30,
        encoding="utf-8",
    )
    general_file.setLevel(logging.INFO)
    general_file.setFormatter(formatter)
    general_file.suffix = "%Y-%m-%d"
    root_logger.addHandler(general_file)

    # Error-only log file (daily rotation, 90 days retention)
    error_file = TimedRotatingFileHandler(
        os.path.join(LOG_DIR, "error.log"),
        when="midnight",
        interval=1,
        backupCount=90,
        encoding="utf-8",
    )
    error_file.setLevel(logging.ERROR)
    error_file.setFormatter(formatter)
    error_file.suffix = "%Y-%m-%d"
    root_logger.addHandler(error_file)

    # Suppress noisy third-party loggers
    logging.getLogger("uvicorn.access").setLevel(logging.WARNING)
    logging.getLogger("watchfiles").setLevel(logging.WARNING)
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("httpcore").setLevel(logging.WARNING)

    logger = logging.getLogger("roastlab")
    logger.info("Logging system initialized (console + file)")
    return logger
