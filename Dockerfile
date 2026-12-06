FROM python:3.12-slim-bookworm

ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa \
    LIBGL_ALWAYS_SOFTWARE=true OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 LP_NUM_THREADS=2
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends libosmesa6 libgl1 fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*
COPY judges/requirements-cpu.txt /app/judges/requirements-cpu.txt
RUN python -m pip install --no-cache-dir -r judges/requirements-cpu.txt
COPY generator/ /app/generator/
COPY proof/ /app/proof/
COPY validator/ /app/validator/
COPY judges/run_offline_check.py /app/judges/run_offline_check.py
RUN useradd --no-log-init --create-home --uid 10001 auditor
USER auditor
ENTRYPOINT ["python", "-m", "judges.run_offline_check"]
