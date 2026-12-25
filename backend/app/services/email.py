import asyncio
import logging
import os
import smtplib
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from datetime import datetime
import httpx
from app.core.config import settings
from app.services.notification_service import NotificationService

logger = logging.getLogger("dr_agri_ai.email")


async def send_purchase_receipt(user_email: str, order_id: str, amount: float) -> bool:
    """Send a marketplace purchase receipt email without blocking the event loop."""
    subject = f"Dr Agri Marketplace Order #{order_id}"
    body = (
        f"Thank you for your purchase of ₹{amount:.2f} on Dr Agri AI.\n"
        f"Order Reference: #{order_id}\n"
        "Your items are being prepared for dispatch."
    )
    await asyncio.to_thread(
        NotificationService.send_email,
        user_email=user_email,
        subject=subject,
        body=body,
    )
    return True

def send_reset_password_email(to_email: str, reset_link: str):
    if not settings.EMAIL_USER or not settings.EMAIL_PASS:
        print("Warning: EMAIL_USER or EMAIL_PASS not set. Cannot send email.")
        return False

    sender_email = settings.EMAIL_USER
    sender_password = settings.EMAIL_PASS

    message = MIMEMultipart("alternative")
    message["Subject"] = "Reset Your Password - Dr Agri AI"
    message["From"] = sender_email
    message["To"] = to_email

    html = f"""
    <html>
      <body style="font-family: Arial, sans-serif; background-color: #f9f9f9; padding: 20px;">
        <div style="max-w-4xl; margin: 0 auto; background-color: #ffffff; padding: 40px; border-radius: 8px; box-shadow: 0 4px 6px rgba(0,0,0,0.1);">
          <h2 style="color: #059669; text-align: center;">Dr Agri AI</h2>
          <p style="color: #374151; font-size: 16px;">Hello,</p>
          <p style="color: #374151; font-size: 16px;">We received a request to reset your password. Click the button below to choose a new one:</p>
          <div style="text-align: center; margin: 30px 0;">
            <a href="{reset_link}" style="background-color: #059669; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">Reset Password</a>
          </div>
          <p style="color: #6b7280; font-size: 14px;">If you did not request this, please ignore this email. This link will expire in 15 minutes.</p>
          <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 20px 0;" />
          <p style="color: #9ca3af; font-size: 12px; text-align: center;">&copy; {datetime.now().year} Dr Agri AI. All rights reserved.</p>
        </div>
      </body>
    </html>
    """

    part = MIMEText(html, "html")
    message.attach(part)

    try:
        # Use settings for server and port instead of hardcoding
        if settings.SMTP_PORT == 465:
            server = smtplib.SMTP_SSL(settings.SMTP_SERVER, settings.SMTP_PORT)
        else:
            server = smtplib.SMTP(settings.SMTP_SERVER, settings.SMTP_PORT)
            server.starttls()
            
        with server:
            server.login(sender_email, sender_password)
            server.sendmail(sender_email, to_email, message.as_string())
        return True
    except smtplib.SMTPAuthenticationError:
        print("❌ SMTP Authentication Error: If using Gmail, Google requires an 'App Password'. You cannot use your standard account password. Please generate a 16-character App Password in your Google Account Security settings.")
        return False
    except Exception as e:
        print(f"Error sending email: {e}")
        return False


def _send_otp_via_smtp_sync(to_email: str, order_ref: str, subject: str, text_body: str, html_body: str) -> dict:
    sender_email = (settings.EMAIL_USER or "").strip()
    sender_password = (settings.EMAIL_PASS or "").strip()
    if not (sender_email and sender_password):
        return {"sent": False, "channel": "in_app_only", "reason": "SMTP credentials not configured"}

    message = MIMEMultipart("alternative")
    message["Subject"] = subject
    message["From"] = sender_email
    message["To"] = to_email
    message.attach(MIMEText(text_body, "plain"))
    message.attach(MIMEText(html_body, "html"))

    try:
        if int(settings.SMTP_PORT) == 465:
            server = smtplib.SMTP_SSL(settings.SMTP_SERVER, int(settings.SMTP_PORT), timeout=10)
        else:
            server = smtplib.SMTP(settings.SMTP_SERVER, int(settings.SMTP_PORT), timeout=10)
            server.starttls()
        with server:
            server.login(sender_email, sender_password)
            server.sendmail(sender_email, to_email, message.as_string())
        return {"sent": True, "channel": "email", "provider": "smtp"}
    except smtplib.SMTPAuthenticationError:
        logger.warning("SMTP authentication failed when sending Delivery OTP for %s", order_ref)
        return {"sent": False, "channel": "in_app_only", "reason": "SMTP authentication failed"}
    except Exception as exc:
        logger.warning("SMTP Delivery OTP send error for %s: %s", order_ref, type(exc).__name__)
        return {"sent": False, "channel": "in_app_only", "reason": "SMTP provider unreachable"}


async def send_transactional_email(
    to_email: str | None,
    subject: str,
    text_body: str,
    html_body: str,
    ref_tag: str = "auth",
) -> dict:
    """
    Sends an email cleanly using:
    1) SendGrid REST API if SENDGRID_API_KEY + sender email are configured, else
    2) Configured SMTP (Gmail App Password, etc.) via EMAIL_USER/EMAIL_PASS.
    Never logs OTPs/tokens and returns structured status safely on error.
    """
    clean_email = str(to_email or "").strip()
    if not clean_email or "@" not in clean_email:
        return {"sent": False, "channel": "in_app_only", "reason": "Recipient email unavailable"}

    sg_key = (os.getenv("SENDGRID_API_KEY") or getattr(settings, "SENDGRID_API_KEY", None) or "").strip()
    sg_from = (os.getenv("SENDGRID_FROM_EMAIL") or getattr(settings, "SENDGRID_FROM_EMAIL", None) or settings.EMAIL_USER or "").strip()
    if sg_key and sg_from:
        payload = {
            "personalizations": [{"to": [{"email": clean_email}]}],
            "from": {"email": sg_from, "name": "Dr Agri AI"},
            "subject": subject,
            "content": [
                {"type": "text/plain", "value": text_body},
                {"type": "text/html", "value": html_body},
            ],
        }
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.post(
                    "https://api.sendgrid.com/v3/mail/send",
                    headers={"Authorization": f"Bearer {sg_key}", "Content-Type": "application/json"},
                    json=payload,
                )
            if 200 <= resp.status_code < 300:
                return {"sent": True, "channel": "email", "provider": "sendgrid"}
            logger.warning("SendGrid email failed (%s) for %s", resp.status_code, ref_tag)
            return {"sent": False, "channel": "in_app_only", "reason": f"SendGrid returned HTTP {resp.status_code}"}
        except Exception as exc:
            logger.warning("SendGrid email error for %s: %s", ref_tag, type(exc).__name__)
            return {"sent": False, "channel": "in_app_only", "reason": "SendGrid unreachable"}

    return await asyncio.to_thread(_send_otp_via_smtp_sync, clean_email, ref_tag, subject, text_body, html_body)


async def send_auth_otp_email(
    to_email: str | None,
    otp_code: str,
    purpose_label: str = "Sign-In Verification",
    expires_minutes: int = 10,
) -> dict:
    """Sends a 6-digit authentication/verification OTP email without logging secrets."""
    subject = f"Dr Agri AI — {purpose_label} Code"
    text_body = (
        f"Your Dr Agri AI {purpose_label.lower()} code is: {otp_code}\n\n"
        f"Valid for {expires_minutes} minutes. Never share this code with anyone.\n"
        f"If you did not request this, secure your account immediately.\n"
    )
    html_body = f"""
    <html>
      <body style="font-family: Arial, sans-serif; background-color: #f8fafc; padding: 24px;">
        <div style="max-width: 520px; margin: 0 auto; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 28px;">
          <h2 style="color: #047857; margin: 0 0 8px 0;">Dr Agri AI Security</h2>
          <p style="color: #0f172a; font-size: 16px; font-weight: bold; margin: 0 0 12px 0;">{purpose_label}</p>
          <p style="color: #475569; font-size: 14px; line-height: 1.5; margin: 0 0 20px 0;">
            Enter the one-time verification code below. Dr Agri AI staff will never ask you for this code.
          </p>
          <div style="background-color: #ecfdf5; border: 2px solid #047857; border-radius: 10px; padding: 16px; text-align: center; margin-bottom: 18px;">
            <span style="font-size: 30px; font-weight: 800; letter-spacing: 8px; color: #047857;">{otp_code}</span>
          </div>
          <p style="color: #64748b; font-size: 12px; margin: 0;">Expires in {expires_minutes} minutes.</p>
        </div>
      </body>
    </html>
    """
    return await send_transactional_email(to_email, subject, text_body, html_body, ref_tag="auth_otp")


async def send_security_alert_email(
    to_email: str | None,
    event_title: str,
    details_text: str,
) -> dict:
    """Best-effort security notification email for lockouts, 2FA changes, and password updates."""
    subject = f"Dr Agri AI Security Alert — {event_title}"
    text_body = f"{event_title}\n\n{details_text}\n\nIf this was not you, reset your password and revoke all active sessions immediately."
    html_body = f"""
    <html>
      <body style="font-family: Arial, sans-serif; background-color: #f8fafc; padding: 24px;">
        <div style="max-width: 520px; margin: 0 auto; background-color: #ffffff; border: 1px solid #fecaca; border-radius: 12px; padding: 28px;">
          <h2 style="color: #b91c1c; margin: 0 0 8px 0;">Security Alert: {event_title}</h2>
          <p style="color: #334155; font-size: 14px; line-height: 1.5;">{details_text}</p>
          <p style="color: #64748b; font-size: 12px; margin-top: 16px;">If this was not you, reset your password immediately and click "Log out all devices" in Account & Security settings.</p>
        </div>
      </body>
    </html>
    """
    return await send_transactional_email(to_email, subject, text_body, html_body, ref_tag="security_alert")


async def send_delivery_otp_email(
    to_email: str | None,
    order_ref: str,
    otp_code: str,
    expires_at_iso: str,
) -> dict:
    """
    Sends a Delivery OTP email to the customer via transactional SendGrid/SMTP pipeline.
    Never logs or leaks the OTP code and returns an honest in_app_only fallback on error.
    """
    subject = f"Dr Agri AI Delivery OTP — Order {order_ref}"
    text_body = (
        f"Your Delivery OTP for order {order_ref} is: {otp_code}\n\n"
        f"Only share this code with your assigned delivery partner once you receive your order.\n"
        f"Valid until: {expires_at_iso}\n"
    )
    html_body = f"""
    <html>
      <body style="font-family: Arial, sans-serif; background-color: #f8fafc; padding: 24px;">
        <div style="max-width: 520px; margin: 0 auto; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 28px;">
          <h2 style="color: #047857; margin: 0 0 8px 0;">Dr Agri AI</h2>
          <p style="color: #0f172a; font-size: 16px; font-weight: bold; margin: 0 0 12px 0;">Your Order {order_ref} is Out for Delivery</p>
          <p style="color: #475569; font-size: 14px; line-height: 1.5; margin: 0 0 20px 0;">
            Share the one-time verification code below with your assigned delivery partner <strong>only after</strong> you receive your package.
          </p>
          <div style="background-color: #ecfdf5; border: 2px solid #047857; border-radius: 10px; padding: 16px; text-align: center; margin-bottom: 18px;">
            <span style="font-size: 30px; font-weight: 800; letter-spacing: 8px; color: #047857;">{otp_code}</span>
          </div>
          <p style="color: #64748b; font-size: 12px; margin: 0;">Expires: {expires_at_iso}</p>
        </div>
      </body>
    </html>
    """
    return await send_transactional_email(to_email, subject, text_body, html_body, ref_tag=order_ref)
