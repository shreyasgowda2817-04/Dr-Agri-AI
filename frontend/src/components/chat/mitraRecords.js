// A short follow-up only needs the topic, never the farmer's private response.
export function followUpHistory(messages, query, fallback) {
  const last = messages.at(-1);
  if (last?.error || last?.isError) return fallback;
  const topic = {tasks: 'tasks', history: 'my scans', personal_plan: 'my crop plan', personal_memory: 'my crop summary'}[last?.intent];
  if (topic && /^(?:and |what about )?(?:tomorrow|today|yesterday|ನಾಳೆ|ಇಂದು|ನಿನ್ನೆ|कल|आज|naale|ivattu|aaj|kal)[?!.।]*$/iu.test(query.trim()))
    return [{role:'user',content:topic}];
  if (['personal_plan', 'personal_memory'].includes(last?.intent) && /^(?:what should i do next|what next|ಮುಂದೇನು|आगे क्या करूँ)[?!.।]*$/iu.test(query.trim()))
    return [{role:'user', content:topic}];
  return fallback;
}

export function entryAmount(query) {
  const digits = query.replace(/[೦-೯०-९]/gu, c => String(c.charCodeAt(0) - (c >= '೦' ? 0xce6 : 0x966)));
  const numbers = digits.match(/[\d,.]*\d/g);
  if (numbers?.length !== 1 || /[-−]|thousand|lakh|hundred|ಸಾವಿರ|हजार|हज़ार/i.test(digits)) return '';
  if (!/^(?:\d+|\d{1,3}(?:,\d{2})*,\d{3})(?:\.\d{1,2})?$/.test(numbers[0])) return '';
  return numbers[0].replaceAll(',', '');
}

// Never append these summaries to stored message text or model history.
export function voiceSummary(result, t) {
  if (result.params?.plan) return t('Plan ready for review in chat. No tasks have been saved.|ಚಾಟ್‌ನಲ್ಲಿ ಯೋಜನೆ ಪರಿಶೀಲಿಸಿ. ಇನ್ನೂ ಕೆಲಸ ಉಳಿಸಿಲ್ಲ.|योजना चैट में जाँचें। अभी कोई काम सहेजा नहीं गया।');
  if (result.needs_permission) return t('Close voice mode and allow access for this answer in chat.|ಧ್ವನಿ ಮೋಡ್ ಮುಚ್ಚಿ ಚಾಟ್‌ನಲ್ಲಿ ಈ ಉತ್ತರಕ್ಕೆ ಅನುಮತಿ ನೀಡಿ.|वॉइस मोड बंद करके चैट में इस जवाब की अनुमति दें।');
  if (result.state === 'unavailable') return t('Records unavailable. Please retry.|ಮಾಹಿತಿ ಸಿಗುತ್ತಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.|जानकारी उपलब्ध नहीं है। फिर कोशिश करें।');
  if (result.state === 'empty') return t('No matching records.|ಹೊಂದುವ ವಿವರಗಳಿಲ್ಲ.|कोई रिकॉर्ड नहीं मिला।');
  const row = result.rows?.[0];
  if (!row || result.state !== 'ready') return result.reply;
  if (result.intent === 'tasks') {
    const tasks = result.rows.slice(0, 3).map(r => r.title || r.task_type).filter(Boolean);
    if (tasks.length) return t('Pending work|ಬಾಕಿ ಕೆಲಸಗಳು|बाकी काम') + '. ' + tasks.join('. ');
  }
  if (result.intent === 'orders' && (row.delivery_status || row.status))
    return t('Order status|ಆರ್ಡರ್ ಸ್ಥಿತಿ|ऑर्डर की स्थिति') + '. ' + (row.delivery_status || row.status);
  if (result.intent === 'history' && row.crop_name)
    return t('Last matching scan|ಕೊನೆಯ ಸ್ಕ್ಯಾನ್|पिछला स्कैन') + '. ' + row.crop_name + '. ' +
      (row.is_uncertain ? t('Unconfirmed. Ask an expert.|ಖಚಿತವಾಗಿಲ್ಲ. ತಜ್ಞರನ್ನು ಕೇಳಿ.|पुष्टि नहीं हुई। विशेषज्ञ से पूछें।') : result.reply);
  return result.reply;
}
