"""
Centralized Real-Time Notification & Alert Management Service for Dr Agri AI.

Integrates:
- MongoDB persistence (`notifications`, `notification_preferences`, `push_subscriptions`, `notification_jobs`)
- Authenticated FastAPI WebSockets (`app.api.websockets.notifications.manager`)
- Email dispatch (SendGrid REST API or SMTP via existing `EMAIL_USER`/`EMAIL_PASS`)
- Optional Twilio SMS dispatch (when configured)
- Optional standards-based Web Push (`pywebpush` + VAPID keys when installed/configured)
- Multilingual EN/KN/HI templates, quiet hours (`Asia/Kolkata` default), OTP redaction, and deduplication.

Never generates fake alerts, never exposes Delivery OTP codes in notifications or push previews,
and never reports false delivery success when a channel is unconfigured or fails.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import smtplib
import uuid
from datetime import datetime, timedelta, timezone
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Any, Dict, Iterable, List, Optional
from zoneinfo import ZoneInfo

import httpx

from app.core.config import settings

logger = logging.getLogger("dr_agri_ai.notifications")

DEFAULT_TIMEZONE = "Asia/Kolkata"

NOTIFICATION_CATEGORIES = (
    "security",
    "crop",
    "weather",
    "scan",
    "market",
    "order",
    "delivery",
    "consultation",
    "scheme",
    "subscription",
    "support",
    "inventory",
    "ads",
    "system",
    "announcement",
)

DEFAULT_PREFERENCES: Dict[str, Any] = {
    "mitra_proactive": False,  # explicit farmer opt-in for daily in-app briefings and market watches
    "in_app": True,
    "push": False,
    "email": True,
    "sms": False,
    "weather_alerts": True,
    "crop_reminders": True,
    "order_updates": True,
    "market_alerts": True,
    "consultation_alerts": True,
    "promotional": False,
    "sound_enabled": True,
    "quiet_hours_enabled": False,
    "quiet_hours_start": "22:00",
    "quiet_hours_end": "07:00",
    "reminder_frequency": "instant",  # instant | daily | weekly
    "timezone": DEFAULT_TIMEZONE,
    "language": "en",
}

CATEGORY_PREF_MAP = {
    "weather": "weather_alerts",
    "crop": "crop_reminders",
    "scan": "crop_reminders",
    "order": "order_updates",
    "delivery": "order_updates",
    "market": "market_alerts",
    "consultation": "consultation_alerts",
    "scheme": "promotional",
    "announcement": "promotional",
}

# Centralized multilingual notification templates (EN / KN / HI)
NOTIFICATION_TEMPLATES: Dict[str, Dict[str, str]] = {
    "mitra.daily.title": {"en": "Mitra daily farm briefing", "kn": "ಮಿತ್ರ ದೈನಂದಿನ ಕೃಷಿ ಸಾರಾಂಶ", "hi": "मित्रा दैनिक खेती सारांश"},
    "mitra.daily.body": {
        "en": "{crops} active crops · {due} tasks due today · {overdue} overdue. Open Mitra for today's briefing.",
        "kn": "{crops} ಸಕ್ರಿಯ ಬೆಳೆಗಳು · ಇಂದು {due} ಕೆಲಸಗಳು · {overdue} ಬಾಕಿ. ಸಾರಾಂಶಕ್ಕಾಗಿ ಮಿತ್ರ ತೆರೆಯಿರಿ.",
        "hi": "{crops} सक्रिय फसलें · आज {due} कार्य · {overdue} बकाया। सारांश के लिए मित्रा खोलें।",
    },
    "mitra.wind.title": {"en": "Wind caution", "kn": "ಗಾಳಿಯ ಎಚ್ಚರಿಕೆ", "hi": "हवा की सावधानी"},
    "mitra.wind.body": {
        "en": "Wind is {wind} m/s. Check label directions and local conditions; avoid spray drift.",
        "kn": "ಗಾಳಿ {wind} ಮೀ/ಸೆ. ಲೇಬಲ್ ಮತ್ತು ಸ್ಥಳೀಯ ಪರಿಸ್ಥಿತಿ ಪರಿಶೀಲಿಸಿ; ಸಿಂಪಡಣೆ ಹರಡುವುದನ್ನು ತಪ್ಪಿಸಿ.",
        "hi": "हवा {wind} मी/से है। लेबल और स्थानीय स्थिति जाँचें; छिड़काव बहने से बचें।",
    },
    "mitra.market.title": {"en": "Mandi watch target reached", "kn": "ಮಂಡಿ ಬೆಲೆ ಗುರಿ ತಲುಪಿದೆ", "hi": "मंडी भाव लक्ष्य पूरा"},
    "mitra.market.body": {
        "en": "{crop} at {market}: ₹{price}/quintal, reported {date} by Agmarknet. Check the current rate before selling.",
        "kn": "{market} ನಲ್ಲಿ {crop}: ₹{price}/ಕ್ವಿಂಟಾಲ್, Agmarknet ದಿನಾಂಕ {date}. ಮಾರಾಟದ ಮೊದಲು ಬೆಲೆ ಪರಿಶೀಲಿಸಿ.",
        "hi": "{market} में {crop}: ₹{price}/क्विंटल, Agmarknet दिनांक {date}। बेचने से पहले भाव जाँचें।",
    },
    # Registration & Security
    "welcome.title": {
        "en": "Welcome to Dr Agri AI",
        "kn": "Dr Agri AI ಗೆ ಸುಸ್ವಾಗತ",
        "hi": "Dr Agri AI में आपका स्वागत है",
    },
    "welcome.body": {
        "en": "Hi {name}, your farmer account is ready. Register your first plot to unlock tailored crop and weather alerts.",
        "kn": "ನಮಸ್ಕಾರ {name}, ನಿಮ್ಮ ಖಾತೆ ಸಿದ್ಧವಾಗಿದೆ. ಬೆಳೆ ಮತ್ತು ಹವಾಮಾನ ಎಚ್ಚರಿಕೆಗಳಿಗಾಗಿ ನಿಮ್ಮ ಮೊದಲ ಜಮೀನು ಸೇರಿಸಿ.",
        "hi": "नमस्ते {name}, आपका खाता तैयार है। फसल और मौसम अलर्ट के लिए अपना पहला खेत जोड़ें।",
    },
    # Crop & Calendar Tasks
    "crop.registered.title": {
        "en": "Crop Registered: {crop_name}",
        "kn": "ಬೆಳೆ ನೋಂದಣಿಯಾಗಿದೆ: {crop_name}",
        "hi": "फसल पंजीकृत: {crop_name}",
    },
    "crop.registered.body": {
        "en": "{crop_name} has been added to your farm calendar. Daily reminders will follow your timezone.",
        "kn": "{crop_name} ಅನ್ನು ನಿಮ್ಮ ಕೃಷಿ ಕ್ಯಾಲೆಂಡರ್‌ಗೆ ಸೇರಿಸಲಾಗಿದೆ. ದೈನಂದಿನ ಜ್ಞಾಪನೆಗಳು ಬರುತ್ತವೆ.",
        "hi": "{crop_name} को आपके कृषि कैलेंडर में जोड़ दिया गया है। दैनिक रिमाइंडर आपको मिलते रहेंगे।",
    },
    "task.created.title": {
        "en": "Task Scheduled: {task_type}",
        "kn": "ಕಾರ್ಯ ನಿಗದಿಪಡಿಸಲಾಗಿದೆ: {task_type}",
        "hi": "कार्य निर्धारित: {task_type}",
    },
    "task.created.body": {
        "en": "{title} is scheduled for {date}.",
        "kn": "{title} ಅನ್ನು {date} ಕ್ಕೆ ನಿಗದಿಪಡಿಸಲಾಗಿದೆ.",
        "hi": "{title} को {date} के लिए निर्धारित किया गया है।",
    },
    "task.due.title": {
        "en": "Reminder: {task_type} Due",
        "kn": "ಜ್ಞಾಪನೆ: {task_type} ಸಮಯವಾಗಿದೆ",
        "hi": "रिमाइंडर: {task_type} का समय",
    },
    "task.due.body": {
        "en": "{title} is due today. Open My Crops to mark it complete.",
        "kn": "{title} ಇಂದು ಪೂರ್ಣಗೊಳಿಸಬೇಕಿದೆ. ನನ್ನ ಬೆಳೆಗಳು ವಿಭಾಗದಲ್ಲಿ ಗುರುತಿಸಿ.",
        "hi": "{title} आज पूरा करना है। मेरी फसलें में जाकर इसे पूर्ण चिह्नित करें।",
    },
    "task.overdue.title": {
        "en": "Overdue Task: {task_type}",
        "kn": "ಬಾಕಿ ಇರುವ ಕಾರ್ಯ: {task_type}",
        "hi": "विलंबित कार्य: {task_type}",
    },
    "task.overdue.body": {
        "en": "{title} is overdue. Open My Crops to reschedule or complete it.",
        "kn": "{title} ಬಾಕಿ ಉಳಿದಿದೆ. ನನ್ನ ಬೆಳೆಗಳು ವಿಭಾಗದಲ್ಲಿ ನವೀಕರಿಸಿ.",
        "hi": "{title} समय से पीछे है। मेरी फसलें में जाकर इसे अपडेट करें।",
    },
    # AI Scan
    "scan.completed.title": {
        "en": "AI Scan Complete: {disease}",
        "kn": "AI ಸ್ಕ್ಯಾನ್ ಪೂರ್ಣಗೊಂಡಿದೆ: {disease}",
        "hi": "AI स्कैन पूरा हुआ: {disease}",
    },
    "scan.completed.body": {
        "en": "Diagnosis ready for {crop}. Review recommended actions and follow up in 5 days.",
        "kn": "{crop} ಬೆಳೆಗೆ ವರದಿ ಸಿದ್ಧವಾಗಿದೆ. ಶಿಫಾರಸುಗಳನ್ನು ಪರಿಶೀಲಿಸಿ.",
        "hi": "{crop} के लिए रिपोर्ट तैयार है। सुझाए गए उपचार देखें और 5 दिन बाद जांच करें।",
    },
    "scan.followup.title": {
        "en": "Crop Health Follow-Up",
        "kn": "ಬೆಳೆ ಆರೋಗ್ಯ ಮರುಪರಿಶೀಲನೆ",
        "hi": "फसल स्वास्थ्य फॉलो-अप",
    },
    "scan.followup.body": {
        "en": "It's been 3+ days since scanning {disease}. Take a quick follow-up photo to track recovery.",
        "kn": "{disease} ಸ್ಕ್ಯಾನ್ ಮಾಡಿ 3 ದಿನಗಳಾಗಿವೆ. ಚೇತರಿಕೆಯನ್ನು ಗಮನಿಸಲು ಹೊಸ ಫೋಟೋ ತೆಗೆಯಿರಿ.",
        "hi": "{disease} स्कैन किए हुए 3 दिन हो गए हैं। सुधार देखने के लिए नई फोटो लें।",
    },
    # Weather
    "weather.rain.title": {
        "en": "Rain chance ({prob}%)",
        "kn": "ಮಳೆಯ ಸಾಧ್ಯತೆ ({prob}%)",
        "hi": "बारिश की संभावना ({prob}%)",
    },
    "weather.rain.body": {
        "en": "Rain probability is {prob}%. Postpone pesticide spraying and check field drainage.",
        "kn": "ಮಳೆ ಸಂಭವನೀಯತೆ {prob}% ಇದೆ. ಔಷಧ ಸಿಂಪಡಣೆ ಮುಂದೂಡಿ.",
        "hi": "बारिश की संभावना {prob}% है। छिड़काव स्थगित करें और जल निकासी जांचें।",
    },
    "weather.heat.title": {
        "en": "High Heat Irrigation Alert ({temp}°C)",
        "kn": "ಹೆಚ್ಚಿನ ತಾಪಮಾನ ನೀರಾವರಿ ಎಚ್ಚರಿಕೆ ({temp}°C)",
        "hi": "तेज गर्मी सिंचाई अलर्ट ({temp}°C)",
    },
    "weather.heat.body": {
        "en": "Temperature reached {temp}°C with low rain chance. Check soil moisture and irrigate early morning.",
        "kn": "ತಾಪಮಾನ {temp}°C ತಲುಪಿದೆ. ಮಣ್ಣಿನ ತೇವಾಂಶ ಪರಿಶೀಲಿಸಿ ಬೆಳಿಗ್ಗೆ ನೀರುಣಿಸಿ.",
        "hi": "तापमान {temp}°C पहुंच गया है। मिट्टी की नमी जांचें और सुबह सिंचाई करें।",
    },
    "weather.disease_risk.title": {
        "en": "High humidity: inspect crop leaves",
        "kn": "ಹೆಚ್ಚಿನ ಆರ್ದ್ರತೆ: ಎಲೆ ಪರಿಶೀಲಿಸಿ",
        "hi": "अधिक नमी: पत्तियाँ जाँचें",
    },
    "weather.disease_risk.body": {
        "en": "Relative humidity is {humidity}%. Inspect leaves for early blight or mildew symptoms.",
        "kn": "ಆರ್ದ್ರತೆ {humidity}% ಇದೆ. ಎಲೆಗಳ ಮೇಲೆ ರೋಗ ಲಕ್ಷಣಗಳನ್ನು ಪರಿಶೀಲಿಸಿ.",
        "hi": "नमी {humidity}% है। पत्तियों पर झुलसा या फफूंदी के लक्षण जांचें।",
    },
    # Market
    "market.alert.title": {
        "en": "Mandi Price Alert: {crop} at ₹{price}/qtl",
        "kn": "ಮಂಡಿ ಬೆಲೆ ಎಚ್ಚರಿಕೆ: {crop} ₹{price}/ಕ್ವಿಂಟಾಲ್",
        "hi": "मंडी भाव अलर्ट: {crop} ₹{price}/क्विंटल",
    },
    "market.alert.body": {
        "en": "{crop} in {market} is now ₹{price}/qtl (target ₹{target}/qtl).",
        "kn": "{market} ಮಾರುಕಟ್ಟೆಯಲ್ಲಿ {crop} ಬೆಲೆ ಈಗ ₹{price}/ಕ್ವಿಂಟಾಲ್ ಆಗಿದೆ (ಗುರಿ ₹{target}).",
        "hi": "{market} में {crop} का भाव अब ₹{price}/क्विंटल है (लक्ष्य ₹{target})।",
    },
    # Orders & Delivery
    "order.placed.title": {
        "en": "Order Placed: {order_ref}",
        "kn": "ಆರ್ಡರ್ ಮಾಡಲಾಗಿದೆ: {order_ref}",
        "hi": "ऑर्डर दर्ज हुआ: {order_ref}",
    },
    "order.placed.body": {
        "en": "Your order {order_ref} ({amount}) has been received.",
        "kn": "ನಿಮ್ಮ ಆರ್ಡರ್ {order_ref} ({amount}) ಸ್ವೀಕರಿಸಲಾಗಿದೆ.",
        "hi": "आपका ऑर्डर {order_ref} ({amount}) प्राप्त हो गया है।",
    },
    "order.paid.title": {
        "en": "Payment Confirmed: {order_ref}",
        "kn": "ಪಾವತಿ ದೃಢೀಕರಿಸಲಾಗಿದೆ: {order_ref}",
        "hi": "भुगतान सफल: {order_ref}",
    },
    "order.paid.body": {
        "en": "Payment of {amount} received for order {order_ref}.",
        "kn": "ಆರ್ಡರ್ {order_ref} ಗೆ {amount} ಪಾವತಿ ಸ್ವೀಕರಿಸಲಾಗಿದೆ.",
        "hi": "ऑर्डर {order_ref} के लिए {amount} का भुगतान प्राप्त हुआ।",
    },
    "order.payment_failed.title": {
        "en": "Payment Failed: {order_ref}",
        "kn": "ಪಾವತಿ ವಿಫಲವಾಗಿದೆ: {order_ref}",
        "hi": "भुगतान विफल: {order_ref}",
    },
    "order.payment_failed.body": {
        "en": "Payment for {order_ref} could not be verified. Please retry from Marketplace.",
        "kn": "ಆರ್ಡರ್ {order_ref} ಪಾವತಿ ದೃಢೀಕರಣ ವಿಫಲವಾಗಿದೆ. ದಯವಿಟ್ಟು ಮರುಪ್ರಯತ್ನಿಸಿ.",
        "hi": "ऑर्डर {order_ref} का भुगतान सत्यापित नहीं हो सका। कृपया पुनः प्रयास करें।",
    },
    "order.refund.title": {
        "en": "Refund Update: {order_ref}",
        "kn": "ಮರುಪಾವತಿ ನವೀಕರಣ: {order_ref}",
        "hi": "रिफंड अपडेट: {order_ref}",
    },
    "order.refund.body": {
        "en": "Refund status for {order_ref} is now: {status}.",
        "kn": "ಆರ್ಡರ್ {order_ref} ಮರುಪಾವತಿ ಸ್ಥಿತಿ: {status}.",
        "hi": "ऑर्डर {order_ref} की रिफंड स्थिति अब: {status} है।",
    },
    "delivery.status.title": {
        "en": "Order {order_ref}: {status}",
        "kn": "ಆರ್ಡರ್ {order_ref}: {status}",
        "hi": "ऑर्डर {order_ref}: {status}",
    },
    "delivery.status.body": {
        "en": "{message}",
        "kn": "{message}",
        "hi": "{message}",
    },
    "delivery.otp_notice.title": {
        "en": "Out for Delivery: {order_ref}",
        "kn": "ವಿತರಣೆಗೆ ಹೊರಟಿದೆ: {order_ref}",
        "hi": "डिलीवरी के लिए निकला: {order_ref}",
    },
    "delivery.otp_notice.body": {
        "en": "Your order {order_ref} is on the way. Open My Orders to view your secure Delivery OTP. Do not share it before receiving your package.",
        "kn": "ನಿಮ್ಮ ಆರ್ಡರ್ {order_ref} ದಾರಿಯಲ್ಲಿದೆ. ಸುರಕ್ಷಿತ ವಿತರಣಾ OTP ನೋಡಲು ನನ್ನ ಆರ್ಡರ್‌ಗಳು ತೆರೆಯಿರಿ.",
        "hi": "आपका ऑर्डर {order_ref} रास्ते में है। अपना सुरक्षित डिलीवरी OTP देखने के लिए मेरे ऑर्डर खोलें।",
    },
    "delivery.offer.title": {
        "en": "New Delivery Assignment: {order_ref}",
        "kn": "ಹೊಸ ವಿತರಣಾ ಕಾರ್ಯ: {order_ref}",
        "hi": "नई डिलीवरी असाइनमेंट: {order_ref}",
    },
    "delivery.offer.body": {
        "en": "Order {order_ref} has been assigned to you. Accept or reject from the Delivery Portal.",
        "kn": "ಆರ್ಡರ್ {order_ref} ನಿಮಗೆ ನಿಯೋಜಿಸಲಾಗಿದೆ. ವಿತರಣಾ ಪೋರ್ಟಲ್‌ನಿಂದ ಸ್ವೀಕರಿಸಿ ಅಥವಾ ನಿರಾಕರಿಸಿ.",
        "hi": "ऑर्डर {order_ref} आपको सौंपा गया है। डिलीवरी पोर्टल से स्वीकार या अस्वीकार करें।",
    },
    "delivery.settled.title": {
        "en": "Settlement Complete: {order_ref}",
        "kn": "ಪಾವತಿ ಇತ್ಯರ್ಥಗೊಂಡಿದೆ: {order_ref}",
        "hi": "भुगतान निपटान पूरा: {order_ref}",
    },
    "delivery.settled.body": {
        "en": "COD cash reconciliation completed for order {order_ref}.",
        "kn": "ಆರ್ಡರ್ {order_ref} ನಗದು ಹೊಂದಾಣಿಕೆ ಪೂರ್ಣಗೊಂಡಿದೆ.",
        "hi": "ऑर्डर {order_ref} के लिए COD नकद मिलान पूरा हो गया है।",
    },
    # Consultation
    "consultation.request.title": {
        "en": "New Consultation Request",
        "kn": "ಹೊಸ ಸಲಹಾ ವಿನಂತಿ",
        "hi": "नया परामर्श अनुरोध",
    },
    "consultation.request.body": {
        "en": "{farmer_name} requested a consultation regarding {topic}.",
        "kn": "{farmer_name} ಅವರು {topic} ಕುರಿತು ಸಲಹೆ ಕೋರಿದ್ದಾರೆ.",
        "hi": "{farmer_name} ने {topic} के बारे में परामर्श मांगा है।",
    },
    "consultation.report.title": {"en": "Consultation report ready", "kn": "ಸಮಾಲೋಚನೆ ವರದಿ ಸಿದ್ಧ", "hi": "परामर्श रिपोर्ट तैयार"},
    "consultation.report.body": {"en": "Your expert has saved a consultation report. Open your consultations to review it.", "kn": "ನಿಮ್ಮ ತಜ್ಞರು ವರದಿ ಉಳಿಸಿದ್ದಾರೆ. ಸಮಾಲೋಚನೆ ತೆರೆಯಿರಿ.", "hi": "आपके विशेषज्ञ ने रिपोर्ट सहेजी है। परामर्श खोलें।"},
    "consultation.progress.title": {"en":"Crop recovery update", "kn":"ಬೆಳೆ ಚೇತರಿಕೆ ಮಾಹಿತಿ", "hi":"फसल की प्रगति"},
    "consultation.progress.body": {"en":"A farmer shared an update. Open consultation history.", "kn":"ರೈತರು ಮಾಹಿತಿ ಹಂಚಿಕೊಂಡಿದ್ದಾರೆ. ಸಮಾಲೋಚನೆ ಇತಿಹಾಸ ತೆರೆಯಿರಿ.", "hi":"किसान ने जानकारी साझा की है। परामर्श इतिहास खोलें।"},
    "consultation.followup.title": {"en":"Crop follow-up due", "kn":"ಬೆಳೆಯ ಸ್ಥಿತಿ ಪರಿಶೀಲಿಸಿ", "hi":"फसल की जाँच का समय"},
    "consultation.followup.body": {"en":"Open your treatment plan and check your crop’s progress.", "kn":"ಚಿಕಿತ್ಸಾ ಯೋಜನೆ ತೆರೆದು ಬೆಳೆ ಪರಿಶೀಲಿಸಿ.", "hi":"उपचार योजना खोलें और फसल की प्रगति देखें।"},
    "consultation.reminder.title": {
        "en": "Upcoming Consultation Reminder",
        "kn": "ಮುಂಬರುವ ಸಲಹಾ ಜ್ಞಾಪನೆ",
        "hi": "आगामी परामर्श रिमाइंडर",
    },
    "consultation.reminder.body": {
        "en": "Your consultation with {partner_name} starts soon ({time_str}).",
        "kn": "{partner_name} ಅವರೊಂದಿಗೆ ನಿಮ್ಮ ಸಲಹೆ ಶೀಘ್ರದಲ್ಲೇ ({time_str}) ಪ್ರಾರಂಭವಾಗುತ್ತದೆ.",
        "hi": "{partner_name} के साथ आपका परामर्श जल्द ({time_str}) शुरू होगा।",
    },
    "consultation.cancelled.title": {
        "en": "Consultation Cancelled",
        "kn": "ಸಲಹೆ ರದ್ದುಪಡಿಸಲಾಗಿದೆ",
        "hi": "परामर्श रद्द किया गया",
    },
    "consultation.cancelled.body": {
        "en": "Consultation {topic} has been cancelled.",
        "kn": "{topic} ಸಲಹೆಯನ್ನು ರದ್ದುಪಡಿಸಲಾಗಿದೆ.",
        "hi": "{topic} परामर्श रद्द कर दिया गया है।",
    },
    # Subscription
    "subscription.expiry.title": {
        "en": "Subscription Expiring Soon",
        "kn": "ಚಂದಾದಾರಿಕೆ ಶೀಘ್ರದಲ್ಲೇ ಮುಕ್ತಾಯ",
        "hi": "सदस्यता जल्द समाप्त होगी",
    },
    "subscription.expiry.body": {
        "en": "Your {plan} plan expires in {days} day(s). Renew to keep uninterrupted Pro access.",
        "kn": "ನಿಮ್ಮ {plan} ಯೋಜನೆ {days} ದಿನಗಳಲ್ಲಿ ಮುಕ್ತಾಯವಾಗುತ್ತದೆ.",
        "hi": "आपका {plan} प्लान {days} दिन में समाप्त हो जाएगा।",
    },
    # Support & Ads & Inventory & Admin
    "support.new.title": {
        "en": "New Support Ticket",
        "kn": "ಹೊಸ ಬೆಂಬಲ ಟಿಕೆಟ್",
        "hi": "नया सहायता टिकट",
    },
    "support.new.body": {
        "en": "Ticket opened: {subject}",
        "kn": "ಹೊಸ ಟಿಕೆಟ್: {subject}",
        "hi": "नया टिकट खोला गया: {subject}",
    },
    "support.reply.title": {
        "en": "Support Reply: {subject}",
        "kn": "ಬೆಂಬಲ ಪ್ರತಿಕ್ರಿಯೆ: {subject}",
        "hi": "सहायता उत्तर: {subject}",
    },
    "support.reply.body": {
        "en": "A new reply was posted on your support ticket.",
        "kn": "ನಿಮ್ಮ ಬೆಂಬಲ ಟಿಕೆಟ್‌ಗೆ ಹೊಸ ಉತ್ತರ ಬಂದಿದೆ.",
        "hi": "आपके सहायता टिकट पर नया उत्तर आया है।",
    },
    "inventory.low.title": {
        "en": "Low Stock Alert: {product}",
        "kn": "ಕಡಿಮೆ ದಾಸ್ತಾನು ಎಚ್ಚರಿಕೆ: {product}",
        "hi": "कम स्टॉक अलर्ट: {product}",
    },
    "inventory.low.body": {
        "en": "{product} has only {stock} unit(s) remaining (threshold: {threshold}).",
        "kn": "{product} ಕೇವಲ {stock} ಉಳಿದಿದೆ.",
        "hi": "{product} की केवल {stock} इकाइयाँ बची हैं।",
    },
    "ads.approval.title": {
        "en": "Ad Campaign Pending Approval",
        "kn": "ಜಾಹೀರಾತು ಅನುಮೋದನೆಗೆ ಬಾಕಿಯಿದೆ",
        "hi": "विज्ञापन स्वीकृति के लिए लंबित",
    },
    "ads.approval.body": {
        "en": "Campaign '{title}' requires admin review.",
        "kn": "'{title}' ಜಾಹೀರಾತು ನಿರ್ವಾಹಕರ ಪರಿಶೀಲನೆಗೆ ಬಾಕಿಯಿದೆ.",
        "hi": "'{title}' अभियान को व्यवस्थापक की समीक्षा चाहिए।",
    },
    "ads.status.title": {
        "en": "Ad Campaign Status: {status}",
        "kn": "ಜಾಹೀರಾತು ಸ್ಥಿತಿ: {status}",
        "hi": "विज्ञापन स्थिति: {status}",
    },
    "ads.status.body": {
        "en": "Your campaign '{title}' is now {status}.{reason_suffix}",
        "kn": "ನಿಮ್ಮ ಜಾಹೀರಾತು '{title}' ಈಗ {status} ಆಗಿದೆ.{reason_suffix}",
        "hi": "आपका अभियान '{title}' अब {status} है।{reason_suffix}",
    },
    "ads.budget_exhausted.title": {
        "en": "Campaign Budget Reached",
        "kn": "ಜಾಹೀರಾತು ಬಜೆಟ್ ಪೂರ್ಣಗೊಂಡಿದೆ",
        "hi": "अभियान बजट पूरा हो गया",
    },
    "ads.budget_exhausted.body": {
        "en": "Campaign '{title}' reached its ₹{budget} INR budget limit and expired.",
        "kn": "'{title}' ಜಾಹೀರಾತು ₹{budget} ಬಜೆಟ್ ಮಿತಿಯನ್ನು ತಲುಪಿದೆ.",
        "hi": "'{title}' अभियान ने ₹{budget} की बजट सीमा पूरी कर ली है।",
    },
    "system.error.title": {
        "en": "Backend Service Error ({status})",
        "kn": "ಸರ್ವರ್ ದೋಷ ({status})",
        "hi": "सर्वर त्रुटि ({status})",
    },
    "system.error.body": {
        "en": "Server error detected on {method} {path}. Inspect Error Logs.",
        "kn": "{method} {path} ನಲ್ಲಿ ದೋಷ ಕಂಡುಬಂದಿದೆ.",
        "hi": "{method} {path} पर त्रुटि पाई गई। लॉग जांचें।",
    },
    "admin.unassigned.title": {
        "en": "Unassigned Order Needs Dispatch",
        "kn": "ನಿಯೋಜಿಸದ ಆರ್ಡರ್ ಬಾಕಿಯಿದೆ",
        "hi": "बिना असाइन किया ऑर्डर लंबित",
    },
    "admin.unassigned.body": {
        "en": "Order {order_ref} is awaiting delivery partner assignment.",
        "kn": "ಆರ್ಡರ್ {order_ref} ವಿತರಣಾ ಪಾಲುದಾರರ ನಿಯೋಜನೆಗಾಗಿ ಕಾಯುತ್ತಿದೆ.",
        "hi": "ऑर्डर {order_ref} डिलीवरी पार्टनर के असाइनमेंट की प्रतीक्षा में है।",
    },
    "admin.partner_new.title": {
        "en": "New Delivery Partner Added",
        "kn": "ಹೊಸ ವಿತರಣಾ ಪಾಲುದಾರರು ಸೇರಿದ್ದಾರೆ",
        "hi": "नया डिलीवरी पार्टनर पंजीकृत",
    },
    "admin.partner_new.body": {
        "en": "{name} has been registered as a delivery partner.",
        "kn": "{name} ವಿತರಣಾ ಪಾಲುದಾರರಾಗಿ ನೋಂದಾಯಿಸಲಾಗಿದೆ.",
        "hi": "{name} को डिलीवरी पार्टनर के रूप में पंजीकृत किया गया है।",
    },
    "summary.weekly.title": {
        "en": "Weekly Farm Summary",
        "kn": "ವಾರದ ಕೃಷಿ ಸಾರಾಂಶ",
        "hi": "साप्ताहिक कृषि सारांश",
    },
    "summary.weekly.body": {
        "en": "{crops} active crops, {pending_tasks} currently pending tasks; {scans} scans in the past seven completed days. Open Mitra for your weekly report.",
        "kn": "{crops} ಸಕ್ರಿಯ ಬೆಳೆಗಳು, {pending_tasks} ಬಾಕಿ ಕೆಲಸಗಳು; ಕಳೆದ ಏಳು ದಿನಗಳಲ್ಲಿ {scans} ಸ್ಕ್ಯಾನ್. ವಾರದ ವರದಿಗಾಗಿ ಮಿತ್ರ ತೆರೆಯಿರಿ.",
        "hi": "{crops} सक्रिय फसलें, {pending_tasks} लंबित कार्य; पिछले सात पूरे दिनों में {scans} स्कैन। साप्ताहिक रिपोर्ट के लिए मित्रा खोलें।",
    },
    "summary.monthly.title": {
        "en": "Monthly Finance Summary",
        "kn": "ಮಾಸಿಕ ಹಣಕಾಸು ಸಾರಾಂಶ",
        "hi": "मासिक वित्तीय सारांश",
    },
    "summary.monthly.body": {
        "en": "Last 30 days: Income {income}, Expenses {expenses}. View full ledger in Finance.",
        "kn": "ಕಳೆದ 30 ದಿನ: ಆದಾಯ {income}, ವೆಚ್ಚ {expenses}.",
        "hi": "पिछले 30 दिन: आय {income}, खर्च {expenses}।",
    },
    "generic.title": {"en": "{title}", "kn": "{title}", "hi": "{title}"},
    "generic.body": {"en": "{message}", "kn": "{message}", "hi": "{message}"},
    "admin.seller.apply.title": {
        "en": "New Seller KYC Application",
        "kn": "ಹೊಸ ಮಾರಾಟಗಾರರ ಕೆವೈಸಿ ಅರ್ಜಿ",
        "hi": "नया विक्रेता केवाईसी आवेदन",
    },
    "admin.seller.apply.body": {
        "en": "{business} ({user}) applied for verified seller verification.",
        "kn": "{business} ({user}) ಪರಿಶೀಲಿತ ಮಾರಾಟಗಾರರ ಅನುಮೋದನೆಗೆ ಅರ್ಜಿ ಸಲ್ಲಿಸಿದ್ದಾರೆ.",
        "hi": "{business} ({user}) ने सत्यापित विक्रेता अनुमोदन के लिए आवेदन किया है।",
    },
    "admin.product.moderate.title": {
        "en": "Product Pending Moderation",
        "kn": "ಉತ್ಪನ್ನ ಅನುಮೋದನೆಗೆ ಬಾಕಿಯಿದೆ",
        "hi": "उत्पाद समीक्षा के लिए लंबित",
    },
    "admin.product.moderate.body": {
        "en": "{product} by {seller} requires admin approval before going live.",
        "kn": "{seller} ರವರ {product} ಪ್ರಕಟಗೊಳ್ಳುವ ಮೊದಲು ಅನುಮೋದನೆ ಅಗತ್ಯವಿದೆ.",
        "hi": "{seller} द्वारा सूचीबद्ध {product} को लाइव होने से पहले अनुमोदन चाहिए।",
    },
    "seller.verification.title": {
        "en": "Seller Account Status: {status}",
        "kn": "ಮಾರಾಟಗಾರರ ಖಾತೆ ಸ್ಥಿತಿ: {status}",
        "hi": "विक्रेता खाता स्थिति: {status}",
    },
    "seller.verification.body": {
        "en": "Your seller verification for {business} is now {status}.",
        "kn": "{business} ಗಾಗಿ ನಿಮ್ಮ ಮಾರಾಟಗಾರರ ಪರಿಶೀಲನೆ ಈಗ {status} ಆಗಿದೆ.",
        "hi": "{business} के लिए आपका विक्रेता सत्यापन अब {status} है।",
    },
    "seller.product_moderated.title": {
        "en": "Listing Review: {status}",
        "kn": "ಉತ್ಪನ್ನ ಪರಿಶೀಲನೆ: {status}",
        "hi": "उत्पाद समीक्षा: {status}",
    },
    "seller.product_moderated.body": {
        "en": "Your product listing '{product}' has been marked {status}.",
        "kn": "ನಿಮ್ಮ ಉತ್ಪನ್ನ '{product}' ಅನ್ನು {status} ಎಂದು ಗುರುತಿಸಲಾಗಿದೆ.",
        "hi": "आपकी उत्पाद सूची '{product}' को {status} चिह्नित किया गया है।",
    },
    "seller.payout_settled.title": {
        "en": "Settlement Payout Completed",
        "kn": "ಮಾರಾಟಗಾರರ ಪಾವತಿ ಪೂರ್ಣಗೊಂಡಿದೆ",
        "hi": "विक्रेता भुगतान पूरा हुआ",
    },
    "seller.payout_settled.body": {
        "en": "Payout of ₹{amount} processed (Ref: {ref}).",
        "kn": "₹{amount} ಪಾವತಿ ಪ್ರಕ್ರಿಯೆಗೊಂಡಿದೆ (Ref: {ref}).",
        "hi": "₹{amount} का भुगतान संसाधित हुआ (Ref: {ref})।",
    },
}


def _normalize_lang(raw: Optional[str]) -> str:
    s = str(raw or "en").strip().lower()
    if s.startswith("kn"):
        return "kn"
    if s.startswith("hi"):
        return "hi"
    return "en"


def _sanitize_no_otp(text: str) -> str:
    """Defense-in-depth: never accidentally emit a raw 6-digit OTP code inside generic notifications."""
    if not text:
        return text
    if "otp" in text.lower():
        return re.sub(r"\b\d{6}\b", "[in My Orders]", text)
    return text


def render_template(key: Optional[str], lang: str, params: Optional[Dict[str, Any]] = None, fallback: str = "") -> str:
    if not key:
        return _sanitize_no_otp(fallback)
    entry = NOTIFICATION_TEMPLATES.get(key)
    if not entry:
        return _sanitize_no_otp(fallback or key)
    tpl = entry.get(lang) or entry.get("en") or fallback
    safe_params = dict(params or {})
    try:
        rendered = tpl.format(**safe_params)
    except Exception:
        rendered = tpl
    return _sanitize_no_otp(rendered)


def _ensure_utc(dt: Any) -> Optional[datetime]:
    if isinstance(dt, datetime):
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    if isinstance(dt, str) and dt.strip():
        try:
            parsed = datetime.fromisoformat(dt.replace("Z", "+00:00"))
            return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
        except Exception:
            return None
    return None


def _safe_zoneinfo(tz_name: Optional[str]) -> ZoneInfo:
    try:
        return ZoneInfo(tz_name or DEFAULT_TIMEZONE)
    except Exception:
        return ZoneInfo(DEFAULT_TIMEZONE)


def _format_inr(amount: float) -> str:
    return f"₹{float(amount or 0):,.2f}"


def is_in_quiet_hours(prefs: Dict[str, Any], now_utc: Optional[datetime] = None) -> bool:
    if not prefs.get("quiet_hours_enabled"):
        return False
    now_dt = now_utc or datetime.now(timezone.utc)
    local_dt = now_dt.astimezone(_safe_zoneinfo(prefs.get("timezone")))
    start_s = str(prefs.get("quiet_hours_start") or "22:00")
    end_s = str(prefs.get("quiet_hours_end") or "07:00")
    try:
        sh, sm = [int(x) for x in start_s.split(":", 1)]
        eh, em = [int(x) for x in end_s.split(":", 1)]
    except Exception:
        return False
    cur_min = local_dt.hour * 60 + local_dt.minute
    start_min = sh * 60 + sm
    end_min = eh * 60 + em
    if start_min == end_min:
        return False
    if start_min < end_min:
        return start_min <= cur_min < end_min
    # Overnight window (e.g. 22:00 -> 07:00)
    return cur_min >= start_min or cur_min < end_min


def serialize_notification(doc: Dict[str, Any]) -> Dict[str, Any]:
    created_dt = _ensure_utc(doc.get("created_at")) or datetime.now(timezone.utc)
    read_dt = _ensure_utc(doc.get("read_at"))
    exp_dt = _ensure_utc(doc.get("expires_at"))
    return {
        "id": str(doc.get("id") or doc.get("_id")),
        "user_id": str(doc.get("user_id") or ""),
        "category": doc.get("category") or "system",
        "type": str(doc.get("legacy_type") or doc.get("category") or "system").upper(),
        "title_key": doc.get("title_key"),
        "body_key": doc.get("body_key"),
        "title": doc.get("title") or "",
        "message": doc.get("message") or "",
        "description": doc.get("message") or "",
        "params": doc.get("params") or {},
        "priority": doc.get("priority") or "normal",
        "entity_id": doc.get("entity_id"),
        "entity_type": doc.get("entity_type"),
        "action_url": doc.get("action_url"),
        "action_id": doc.get("entity_id"),
        "actions": doc.get("actions") or [],
        "is_read": bool(doc.get("is_read")),
        "read_at": read_dt.isoformat() if read_dt else None,
        "channels": doc.get("channels") or ["in_app"],
        "delivery_status": doc.get("delivery_status") or {},
        "dedup_key": doc.get("dedup_key"),
        "timestamp": created_dt.isoformat(),
        "created_at": created_dt.isoformat(),
        "expires_at": exp_dt.isoformat() if exp_dt else None,
    }


async def get_effective_preferences(db, user_id: str, user_doc: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    prefs = dict(DEFAULT_PREFERENCES)
    if user_doc is None:
        user_doc = await db["users"].find_one({"id": str(user_id)}) or {}
    legacy = user_doc.get("notifications") if isinstance(user_doc.get("notifications"), dict) else {}
    if "email_alerts" in legacy:
        prefs["email"] = bool(legacy["email_alerts"])
    if "sms_alerts" in legacy:
        prefs["sms"] = bool(legacy["sms_alerts"])
    if "marketing" in legacy:
        prefs["promotional"] = bool(legacy["marketing"])
    if "in_app_calendar" in legacy:
        prefs["crop_reminders"] = bool(legacy["in_app_calendar"])
    if user_doc.get("preferred_language"):
        prefs["language"] = _normalize_lang(user_doc.get("preferred_language"))

    stored = await db["notification_preferences"].find_one({"user_id": str(user_id)})
    if isinstance(stored, dict):
        for k in DEFAULT_PREFERENCES:
            if k in stored and stored[k] is not None:
                prefs[k] = stored[k]
    prefs["language"] = _normalize_lang(prefs.get("language"))
    return prefs


def is_web_push_configured() -> bool:
    pub = (os.getenv("VAPID_PUBLIC_KEY") or getattr(settings, "VAPID_PUBLIC_KEY", None) or "").strip()
    priv = (os.getenv("VAPID_PRIVATE_KEY") or getattr(settings, "VAPID_PRIVATE_KEY", None) or "").strip()
    if not (pub and priv):
        return False
    try:
        import pywebpush  # noqa: F401
        return True
    except ImportError:
        return False


async def send_web_push_to_user(db, user_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    pub = (os.getenv("VAPID_PUBLIC_KEY") or getattr(settings, "VAPID_PUBLIC_KEY", None) or "").strip()
    priv = (os.getenv("VAPID_PRIVATE_KEY") or getattr(settings, "VAPID_PRIVATE_KEY", None) or "").strip()
    subj = (os.getenv("VAPID_SUBJECT") or getattr(settings, "VAPID_SUBJECT", None) or "mailto:support@dragri.in").strip()
    if not (pub and priv):
        return {"status": "unconfigured", "sent": 0}
    try:
        from pywebpush import webpush, WebPushException
    except ImportError:
        return {"status": "library_missing", "sent": 0}

    subs = await db["push_subscriptions"].find({"user_id": str(user_id)}).to_list(length=20)
    if not subs:
        return {"status": "no_devices", "sent": 0}

    sent = 0
    for sub in subs:
        sub_info = {"endpoint": sub.get("endpoint"), "keys": sub.get("keys") or {}}
        try:
            await asyncio.to_thread(
                webpush,
                subscription_info=sub_info,
                data=json.dumps(payload),
                vapid_private_key=priv,
                vapid_claims={"sub": subj},
            )
            sent += 1
        except WebPushException as exc:
            resp = getattr(exc, "response", None)
            if resp is not None and getattr(resp, "status_code", None) in (404, 410):
                await db["push_subscriptions"].delete_one({"endpoint": sub.get("endpoint")})
        except Exception as exc:
            logger.warning("WebPush delivery failed for %s: %s", user_id, type(exc).__name__)
    return {"status": "delivered" if sent > 0 else "failed", "sent": sent}


def _send_notification_email_sync(to_email: str, subject: str, text_body: str) -> str:
    if not to_email or "@" not in to_email:
        return "no_email"
    from app.services.email import _resolve_email_config, _send_otp_via_smtp_sync

    cfg = _resolve_email_config()
    if not cfg["configured"]:
        return "unconfigured"

    html_body = f"<p style='font-family:sans-serif;white-space:pre-line'>{text_body}</p>"
    for provider in cfg["chain"]:
        try:
            if provider == "sendgrid":
                r = httpx.post(
                    "https://api.sendgrid.com/v3/mail/send",
                    headers={"Authorization": f"Bearer {cfg['sg_key']}", "Content-Type": "application/json"},
                    json={
                        "personalizations": [{"to": [{"email": to_email}]}],
                        "from": {"email": cfg["sg_from"], "name": cfg["from_name"]},
                        "subject": subject,
                        "content": [{"type": "text/plain", "value": text_body}, {"type": "text/html", "value": html_body}],
                    },
                    timeout=8.0,
                )
                if 200 <= r.status_code < 300:
                    return "delivered"
            elif provider == "resend":
                r = httpx.post(
                    "https://api.resend.com/emails",
                    headers={"Authorization": f"Bearer {cfg['rs_key']}", "Content-Type": "application/json"},
                    json={"from": f"{cfg['from_name']} <{cfg['rs_from']}>", "to": [to_email], "subject": subject, "text": text_body},
                    timeout=8.0,
                )
                if 200 <= r.status_code < 300:
                    return "delivered"
            elif provider == "smtp":
                smtp_res = _send_otp_via_smtp_sync(to_email, "notification", subject, text_body, html_body, cfg)
                if smtp_res.get("sent"):
                    return "delivered"
        except Exception as exc:
            logger.warning("Notification email (%s) failed: %s", provider, type(exc).__name__)
    return "failed"


async def _send_notification_sms(phone: Optional[str], body: str) -> str:
    if not phone:
        return "no_phone"
    sid = (os.getenv("TWILIO_ACCOUNT_SID") or getattr(settings, "TWILIO_ACCOUNT_SID", None) or "").strip()
    tok = (os.getenv("TWILIO_AUTH_TOKEN") or getattr(settings, "TWILIO_AUTH_TOKEN", None) or "").strip()
    frm = (os.getenv("TWILIO_FROM_NUMBER") or getattr(settings, "TWILIO_FROM_NUMBER", None) or "").strip()
    if not (sid and tok and frm):
        return "unconfigured"
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            r = await client.post(
                f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json",
                data={"To": phone, "From": frm, "Body": body},
                auth=(sid, tok),
            )
        return "delivered" if 200 <= r.status_code < 300 else "failed"
    except Exception:
        return "failed"


async def get_unread_counts(db, user_id: str) -> Dict[str, int]:
    uid = str(user_id)
    unread = await db["notifications"].count_documents({"user_id": uid, "is_read": False})
    important = await db["notifications"].count_documents(
        {"user_id": uid, "is_read": False, "priority": {"$in": ["high", "critical"]}}
    )
    return {"unread_count": int(unread), "important_count": int(important)}


async def send_notification(
    db,
    user_id: str,
    category: str,
    title_key: Optional[str] = None,
    body_key: Optional[str] = None,
    params: Optional[Dict[str, Any]] = None,
    *,
    title: Optional[str] = None,
    message: Optional[str] = None,
    priority: str = "normal",
    entity_id: Optional[str] = None,
    entity_type: Optional[str] = None,
    action_url: Optional[str] = None,
    actions: Optional[List[Dict[str, Any]]] = None,
    dedup_key: Optional[str] = None,
    channels: Optional[Iterable[str]] = None,
    bypass_prefs: bool = False,
    ttl_days: int = 90,
    legacy_type: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """
    Creates a persistent, deduplicated, preference-aware MongoDB notification,
    pushes it over authenticated WebSockets to all active user sessions/devices,
    and optionally dispatches Push / Email / SMS channels honestly.
    """
    if db is None or not user_id:
        return None
    uid = str(user_id)
    if dedup_key:
        existing = await db["notifications"].find_one({"user_id": uid, "dedup_key": dedup_key})
        if existing:
            return serialize_notification(existing)

    user_doc = await db["users"].find_one({"id": uid}) or {}
    prefs = await get_effective_preferences(db, uid, user_doc)
    lang = prefs.get("language", "en")
    is_security = category == "security" or bypass_prefs

    # The new proactive channel must explicitly be opted in, including races with revocation.
    if title_key in {"mitra.daily.title", "mitra.market.title", "mitra.weather.title"} and (
        not prefs.get("mitra_proactive") or not prefs.get("in_app", True)
    ):
        return None

    # Respect category preference (security notifications always delivered)
    cat_pref = CATEGORY_PREF_MAP.get(category)
    if not is_security and cat_pref and not prefs.get(cat_pref, True):
        return None

    in_quiet = (not is_security) and is_in_quiet_hours(prefs) and priority != "critical"

    rendered_title = render_template(title_key, lang, params, fallback=title or "Notification")
    rendered_body = render_template(body_key, lang, params, fallback=message or "")
    safe_params = dict(params or {})
    if "otp" in json.dumps(safe_params).lower():
        safe_params = {k: "[redacted]" if "otp" in k.lower() else v for k, v in safe_params.items()}

    req_channels = list(channels) if channels is not None else ["in_app"]
    delivery_status: Dict[str, str] = {}
    now_dt = datetime.now(timezone.utc)
    nid = str(uuid.uuid4())
    doc = {
        "id": nid,
        "user_id": uid,
        "category": category if category in NOTIFICATION_CATEGORIES else "system",
        "legacy_type": legacy_type or category.upper(),
        "title_key": title_key,
        "body_key": body_key,
        "title": rendered_title,
        "message": rendered_body,
        "params": safe_params,
        "priority": priority if priority in ("low", "normal", "high", "critical") else "normal",
        "entity_id": str(entity_id) if entity_id else None,
        "entity_type": entity_type,
        "action_url": action_url,
        "actions": actions or [],
        "is_read": False,
        "read_at": None,
        "channels": req_channels,
        "delivery_status": delivery_status,
        "dedup_key": dedup_key,
        "created_at": now_dt,
        "expires_at": now_dt + timedelta(days=max(1, ttl_days)),
    }

    # In-app persistence check
    if "in_app" in req_channels:
        if is_security or prefs.get("in_app", True):
            delivery_status["in_app"] = "delivered"
        else:
            delivery_status["in_app"] = "skipped_pref"

    try:
        await db["notifications"].insert_one(doc)
    except Exception:
        # Handle concurrent unique dedup_key race gracefully
        if dedup_key:
            existing = await db["notifications"].find_one({"user_id": uid, "dedup_key": dedup_key})
            if existing:
                return serialize_notification(existing)
        raise

    serialized = serialize_notification(doc)

    # Real-time WebSocket push to all active devices/tabs for this user
    if delivery_status.get("in_app") == "delivered":
        try:
            from app.api.websockets.notifications import manager
            counts = await get_unread_counts(db, uid)
            await manager.send_personal_message(
                {
                    "type": "NOTIFICATION",
                    "notification": serialized,
                    "unread_count": counts["unread_count"],
                    "important_count": counts["important_count"],
                    "sound_enabled": bool(prefs.get("sound_enabled", True)) and not in_quiet,
                },
                uid,
            )
        except Exception as exc:
            logger.debug("WS notification push skipped: %s", exc)

    # Optional Browser Push
    if "push" in req_channels:
        if not is_security and not prefs.get("push", False):
            delivery_status["push"] = "skipped_pref"
        elif in_quiet:
            delivery_status["push"] = "skipped_quiet_hours"
        else:
            push_res = await send_web_push_to_user(
                db,
                uid,
                {
                    "id": nid,
                    "title": rendered_title,
                    "body": rendered_body,
                    "url": action_url or "/notifications",
                    "category": doc["category"],
                    "priority": doc["priority"],
                },
            )
            delivery_status["push"] = push_res["status"]

    # Optional Email
    if "email" in req_channels:
        if not is_security and not prefs.get("email", True):
            delivery_status["email"] = "skipped_pref"
        elif in_quiet:
            delivery_status["email"] = "skipped_quiet_hours"
        else:
            delivery_status["email"] = await asyncio.to_thread(
                _send_notification_email_sync,
                str(user_doc.get("email") or ""),
                f"Dr Agri AI — {rendered_title}",
                f"{rendered_body}\n\nOpen Dr Agri AI to view details.",
            )

    # Optional SMS
    if "sms" in req_channels:
        if not is_security and not prefs.get("sms", False):
            delivery_status["sms"] = "skipped_pref"
        elif in_quiet:
            delivery_status["sms"] = "skipped_quiet_hours"
        else:
            delivery_status["sms"] = await _send_notification_sms(user_doc.get("phone"), f"{rendered_title}: {rendered_body}")

    # Persist channel delivery statuses honestly
    await db["notifications"].update_one({"id": nid}, {"$set": {"delivery_status": delivery_status}})
    serialized["delivery_status"] = delivery_status
    return serialized


async def notify_admins(
    db,
    category: str,
    title_key: Optional[str] = None,
    body_key: Optional[str] = None,
    params: Optional[Dict[str, Any]] = None,
    *,
    title: Optional[str] = None,
    message: Optional[str] = None,
    priority: str = "high",
    entity_id: Optional[str] = None,
    entity_type: Optional[str] = None,
    action_url: Optional[str] = None,
    dedup_key: Optional[str] = None,
    include_warehouse: bool = False,
) -> int:
    roles = ["ADMIN", "SUPER_ADMIN"] + (["WAREHOUSE_MANAGER"] if include_warehouse else [])
    admins = await db["users"].find({"role": {"$in": roles}, "is_active": {"$ne": False}}).to_list(length=50)
    sent = 0
    for adm in admins:
        aid = str(adm.get("id") or adm.get("_id"))
        if not aid:
            continue
        res = await send_notification(
            db,
            aid,
            category=category,
            title_key=title_key,
            body_key=body_key,
            params=params,
            title=title,
            message=message,
            priority=priority,
            entity_id=entity_id,
            entity_type=entity_type,
            action_url=action_url,
            dedup_key=f"{dedup_key}" if dedup_key else None,
        )
        if res:
            sent += 1
    return sent


async def _claim_scheduled_job(db, job_key: str, ttl_days: int = 14) -> bool:
    """Atomic restart-safe claim guaranteeing a scheduled job executes only once per window."""
    existing = await db["notification_jobs"].find_one({"job_key": job_key})
    if existing:
        return False
    now_dt = datetime.now(timezone.utc)
    try:
        await db["notification_jobs"].insert_one(
            {
                "job_key": job_key,
                "ran_at": now_dt,
                "expires_at": now_dt + timedelta(days=ttl_days),
            }
        )
        return True
    except Exception:
        return False


async def send_due_followups(db, now):
    # Catch up after a sleeping worker without replaying old plans.
    rows = await db["prescriptions"].find({"status":"issued", "reminder_processed":{"$ne":True},
        "follow_up_at":{"$gte":now-timedelta(days=2), "$lte":now}},
        {"farmer_id":1,"call_id":1,"follow_up_at":1}).sort("follow_up_at",1).limit(100).to_list(100)
    sent = 0
    for row in rows:
        uid = row.get("farmer_id")
        cid = row.get("call_id")
        if not uid or not cid:
            continue
        key = f"consult:followup:{cid}:{uid}"
        try:
            notice = await send_notification(db, str(uid), category="consultation",
                title_key="consultation.followup.title", body_key="consultation.followup.body",
                entity_id=cid, entity_type="consultation", action_url="/consult?tab=plans",
                dedup_key=key, channels=["in_app","push"])
            await db["prescriptions"].update_one({"_id":row["_id"]},{"$set":{"reminder_processed":True}})
            sent += int(bool(notice))
        except Exception:
            logger.warning("Consultation reminder deferred.")
    return sent


async def run_scheduled_notifications(db, now_utc: Optional[datetime] = None) -> Dict[str, int]:
    """
    Restart-safe periodic alert generator backed strictly by real MongoDB records
    and real weather data (zero fabricated alerts).
    """
    now_dt = now_utc or datetime.now(timezone.utc)
    created_counts = {
        "tasks": 0,
        "inventory": 0,
        "unassigned_orders": 0,
        "subscriptions": 0,
        "consultations": 0,
        "summaries": 0,
    }

    # 1. Daily crop task reminders (IST-aligned overdue vs due-today without conflicting alerts)
    ist_tz = timezone(timedelta(hours=5, minutes=30))
    now_ist = now_dt.astimezone(ist_tz)
    today_start_utc = now_ist.replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
    today_end_utc = today_start_utc + timedelta(days=1)

    tasks = await db["crop_tasks"].find({"is_completed": False}).to_list(length=300)
    for task in tasks:
        uid = str(task.get("user_id") or "")
        if not uid:
            continue
        sched = _ensure_utc(task.get("scheduled_date"))
        if not sched or sched >= today_end_utc:
            continue
        tid = str(task.get("id") or task.get("_id"))
        is_overdue = sched < today_start_utc
        if is_overdue:
            # Resolve any stale "due today" alert once a task enters overdue status
            try:
                await db["notifications"].update_many(
                    {
                        "user_id": uid,
                        "entity_id": tid,
                        "entity_type": "crop_task",
                        "title_key": "task.due.title",
                        "is_resolved": {"$ne": True},
                    },
                    {"$set": {"is_read": True, "is_resolved": True, "resolved_at": now_dt}},
                )
            except Exception:
                pass
            dedup = f"task_overdue:{tid}"
            t_key = "task.overdue.title"
            b_key = "task.overdue.body"
            prio = "high"
        else:
            dedup = f"task_due:{tid}"
            t_key = "task.due.title"
            b_key = "task.due.body"
            prio = "normal"

        if not await _claim_scheduled_job(db, f"{uid}:{dedup}"):
            continue
        res = await send_notification(
            db,
            uid,
            category="crop",
            title_key=t_key,
            body_key=b_key,
            params={"task_type": task.get("task_type") or "Farm Task", "title": task.get("title") or "Pending Task"},
            priority=prio,
            entity_id=tid,
            entity_type="crop_task",
            action_url="/crops?tab=tasks",
            actions=[{"id": "complete_task", "label": "Mark Complete", "method": "PUT", "endpoint": f"/calendar/tasks/{tid}/complete"}],
            dedup_key=dedup,
            channels=["in_app", "push"],
            legacy_type="CALENDAR",
        )
        if res:
            created_counts["tasks"] += 1

    # 2. Admin low-inventory / out-of-stock alerts (deduplicated per day per unresolved item)
    day_key = now_dt.strftime("%Y-%m-%d")
    inv_items = await db["warehouse_items"].find({}).to_list(length=500)
    for item in inv_items:
        stock = float(item.get("current_stock") or 0)
        threshold = float(item.get("reorder_threshold") or 0)
        if stock <= threshold:
            iid = str(item.get("id") or item.get("_id"))
            inv_dedup = f"inv_low:{iid}:{'oos' if stock <= 0 else 'low'}:{day_key}"
            if not await _claim_scheduled_job(db, inv_dedup):
                continue
            cnt = await notify_admins(
                db,
                category="inventory",
                title_key="inventory.low.title",
                body_key="inventory.low.body",
                params={"product": item.get("product_name") or "Product", "stock": int(stock), "threshold": int(threshold)},
                priority="critical" if stock <= 0 else "high",
                entity_id=iid,
                entity_type="inventory",
                action_url="/admin/inventory",
                dedup_key=inv_dedup,
                include_warehouse=True,
            )
            created_counts["inventory"] += cnt

    # 3. Admin unassigned order alerts (older than 30 minutes)
    shipments = await db["shipments"].find({"delivery_status": "Ready for Pickup"}).to_list(length=100)
    for sh in shipments:
        if sh.get("driver_id"):
            continue
        upd = _ensure_utc(sh.get("updated_at") or sh.get("created_at"))
        if upd and (now_dt - upd).total_seconds() >= 1800:
            oid = str(sh.get("order_id") or "")
            un_dedup = f"unassigned:{oid}"
            if not await _claim_scheduled_job(db, un_dedup):
                continue
            cnt = await notify_admins(
                db,
                category="delivery",
                title_key="admin.unassigned.title",
                body_key="admin.unassigned.body",
                params={"order_ref": sh.get("order_ref") or oid},
                priority="high",
                entity_id=oid,
                entity_type="order",
                action_url="/admin/unassigned-orders",
                dedup_key=un_dedup,
            )
            created_counts["unassigned_orders"] += cnt

    # 4. Subscription expiry reminders (<= 7 days left)
    users = await db["users"].find({"is_active": {"$ne": False}}).to_list(length=500)
    for u in users:
        uid = str(u.get("id") or u.get("_id"))
        sub = u.get("subscription") if isinstance(u.get("subscription"), dict) else {}
        if sub.get("status") == "active" and sub.get("end_date"):
            end_dt = _ensure_utc(sub.get("end_date"))
            if end_dt:
                days_left = (end_dt - now_dt).days
                if 0 <= days_left <= 7:
                    milestone = "1d" if days_left <= 1 else "7d"
                    dedup = f"sub_exp:{uid}:{milestone}:{end_dt.strftime('%Y-%m-%d')}"
                    if await _claim_scheduled_job(db, dedup):
                        res = await send_notification(
                            db,
                            uid,
                            category="subscription",
                            title_key="subscription.expiry.title",
                            body_key="subscription.expiry.body",
                            params={"plan": sub.get("plan_name") or "Pro", "days": max(1, days_left)},
                            priority="high",
                            action_url="/settings/billing",
                            dedup_key=dedup,
                            channels=["in_app", "email"],
                        )
                        if res:
                            created_counts["subscriptions"] += 1

        # 5. Weekly farm summary (Mondays) & Monthly financial summary (1st) in user timezone
        prefs = await get_effective_preferences(db, uid, u)
        local_now = now_dt.astimezone(_safe_zoneinfo(prefs.get("timezone")))
        if str(u.get("role") or "").upper() == "FARMER":
            if local_now.weekday() == 0 and prefs.get("crop_reminders", True):
                wk_key = f"weekly_sum:{uid}:{local_now.strftime('%Y-%W')}"
                if await _claim_scheduled_job(db, wk_key):
                    from app.services.mitra_briefing import crop_filter
                    end = local_now.replace(hour=0, minute=0, second=0, microsecond=0)
                    start = end - timedelta(days=7)
                    crops_cnt = await db["crops"].count_documents(crop_filter(uid))
                    tasks_cnt = await db["crop_tasks"].count_documents({"user_id": uid, "is_completed": False})
                    scans_cnt = await db["disease_reports"].count_documents({"user_id": uid, "created_at": {"$gte": start.astimezone(timezone.utc), "$lt": end.astimezone(timezone.utc)}})
                    if crops_cnt or tasks_cnt or scans_cnt:
                        res = await send_notification(
                            db,
                            uid,
                            category="crop",
                            title_key="summary.weekly.title",
                            body_key="summary.weekly.body",
                            params={"crops": crops_cnt, "pending_tasks": tasks_cnt, "scans": scans_cnt},
                            priority="low",
                            action_url="/agronomy",
                            dedup_key=wk_key,
                        )
                        if res:
                            created_counts["summaries"] += 1

            if local_now.day == 1:
                mo_key = f"monthly_fin:{uid}:{local_now.strftime('%Y-%m')}"
                if await _claim_scheduled_job(db, mo_key):
                    revs = await db["revenues"].find({"user_id": uid}).to_list(length=500)
                    exps = await db["expenses"].find({"user_id": uid}).to_list(length=500)
                    cutoff = now_dt - timedelta(days=30)
                    inc = sum(float(r.get("amount") or 0) for r in revs if (_ensure_utc(r.get("date") or r.get("created_at")) or cutoff) >= cutoff)
                    exp = sum(float(e.get("amount") or 0) for e in exps if (_ensure_utc(e.get("date") or e.get("created_at")) or cutoff) >= cutoff)
                    if inc > 0 or exp > 0:
                        res = await send_notification(
                            db,
                            uid,
                            category="market",
                            title_key="summary.monthly.title",
                            body_key="summary.monthly.body",
                            params={"income": _format_inr(inc), "expenses": _format_inr(exp)},
                            priority="low",
                            action_url="/finance",
                            dedup_key=mo_key,
                        )
                        if res:
                            created_counts["summaries"] += 1

    # 6. Consultation appointment reminders (within next 60 minutes)
    appts = await db["consultations"].find({"status": {"$in": ["scheduled", "confirmed", "accepted"]}}).to_list(length=100)
    appts += await db["active_calls"].find({"status": {"$in": ["scheduled", "accepted"]},
        "scheduled_time": {"$gte": now_dt, "$lte": now_dt + timedelta(hours=1)}}).to_list(length=100)
    for appt in appts:
        sched = _ensure_utc(appt.get("scheduled_time") or appt.get("appointment_time"))
        if not sched:
            continue
        delta_min = (sched - now_dt).total_seconds() / 60
        if 0 <= delta_min <= 60:
            aid = str(appt.get("id") or appt.get("_id"))
            for target_uid, partner_name in [
                (str(appt.get("farmer_id") or ""), appt.get("expert_name") or "Expert"),
                (str(appt.get("expert_id") or ""), appt.get("farmer_name") or "Farmer"),
            ]:
                if not target_uid:
                    continue
                dedup = f"appt_rem:{aid}:{target_uid}:{sched.isoformat()}"
                if await _claim_scheduled_job(db, dedup):
                    time_str = sched.astimezone(_safe_zoneinfo(DEFAULT_TIMEZONE)).strftime("%I:%M %p")
                    res = await send_notification(
                        db,
                        target_uid,
                        category="consultation",
                        title_key="consultation.reminder.title",
                        body_key="consultation.reminder.body",
                        params={"partner_name": partner_name, "time_str": time_str},
                        priority="high",
                        entity_id=aid,
                        entity_type="consultation",
                        action_url="/expert-dashboard" if target_uid == str(appt.get("expert_id") or "") else "/consult",
                        dedup_key=dedup,
                        channels=["in_app", "push"],
                    )
                    if res:
                        created_counts["consultations"] += 1

    try:
        created_counts["consultations"] += await send_due_followups(db,now_dt)
    except Exception:
        logger.warning("Consultation follow-up pass unavailable.")

    # Phase 13: reuse this existing worker, with bounded opt-in batches and no paid channels.
    try:
        from app.services.mitra_briefing import run_daily_reminders
        created_counts["mitra"] = await run_daily_reminders(db, now_dt, get_effective_preferences, send_notification, is_in_quiet_hours, claim=_claim_scheduled_job)
    except Exception:
        logger.warning("Mitra proactive reminder pass unavailable.")
        created_counts["mitra"] = 0
    return created_counts


class NotificationService:
    """Backward-compatible wrapper preserved for existing email.py callers."""

    @staticmethod
    def send_email(user_email: str, subject: str, body: str, user_prefs: dict = None):
        if user_prefs and user_prefs.get("email_alerts") is False:
            return "skipped_pref"
        from app.services.email import is_email_delivery_configured
        if not is_email_delivery_configured():
            logger.info("Email skipped (unconfigured provider)")
            return "unconfigured"
        return _send_notification_email_sync(user_email, subject, body)

    @staticmethod
    def send_sms(phone_number: str, message: str, user_prefs: dict = None):
        if user_prefs and user_prefs.get("sms_alerts") is False:
            return "skipped_pref"
        if not settings.TWILIO_ACCOUNT_SID or not settings.TWILIO_AUTH_TOKEN:
            logger.info("SMS skipped (unconfigured Twilio) for %s", phone_number)
            return "unconfigured"
        try:
            url = f"https://api.twilio.com/2010-04-01/Accounts/{settings.TWILIO_ACCOUNT_SID}/Messages.json"
            with httpx.Client(timeout=8.0) as client:
                response = client.post(
                    url,
                    auth=(settings.TWILIO_ACCOUNT_SID, settings.TWILIO_AUTH_TOKEN),
                    data={"To": phone_number, "From": settings.TWILIO_FROM_NUMBER, "Body": message},
                )
                response.raise_for_status()
            return "delivered"
        except Exception as exc:
            logger.error("SMS failed for %s: %s", phone_number, type(exc).__name__)
            return "failed"
