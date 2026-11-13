
from services.background_worker import run_worker


if __name__ == "__main__":
    run_worker(poll_interval=5)
