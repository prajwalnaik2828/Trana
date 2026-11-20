# TRANA Backend

## Setup and Run (PowerShell)

### Create and Activate Virtual Environment
```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

### Run the Server
From the `backend` directory:
```powershell
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

## Reset the Demo
1. Stop the running uvicorn server (`Ctrl+C`).
2. Delete the SQLite database file:
```powershell
Remove-Item -Path data\trana.db -ErrorAction SilentlyContinue
```
3. Restart the server.

## Run Tests
From the `backend` directory:
```powershell
pytest
```
