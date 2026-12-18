FROM python:3.12-slim
RUN pip install --no-cache-dir jupyterlab psutil matplotlib numpy psycopg2-binary
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu
WORKDIR /notebooks
CMD jupyter lab --ip=0.0.0.0 --port=8888 --no-browser --allow-root --ServerApp.token="$JUPYTER_TOKEN"
