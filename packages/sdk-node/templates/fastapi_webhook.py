# 15-Line Python FastAPI Zerohold Webhook Verification Template
import hmac, hashlib, time
from fastapi import FastAPI, Header, HTTPException, Request

app = FastAPI()
WEBHOOK_SECRET = "zh_whsec_your_secret"

@app.post("/webhooks/zerohold")
async def zerohold_webhook(request: Request, zerohold_signature: str = Header(...)):
    raw = (await request.body()).decode()
    parts = dict(item.split("=") for item in zerohold_signature.split(","))
    expected = hmac.new(WEBHOOK_SECRET.encode(), f"{parts['t']}.{raw}".encode(), hashlib.sha256).hexdigest()
    if abs(time.time() - int(parts["t"])) > 300 or not hmac.compare_digest(expected, parts["v1"]):
        raise HTTPException(status_code=400, detail="Invalid Zerohold signature")
    return {"received": True}
