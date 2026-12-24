const messages={
 booking_disabled:'Online booking is unavailable. Please contact the practice.',
 booking_unavailable:'Online booking is unavailable. Please contact the practice.',
 intake_closed:'Online booking is unavailable. Please contact the practice.',
 // Since 073 this interface sends only format 3 requests, so the engine answers this only to a website whose settings
 // are not yet format 3: the move's window, when booking is off.
 upgrade_required:'Online booking is unavailable. Please contact the practice.',
 please_wait:'Please wait before trying again. Your saved booking has not been reset.',
 rate_limited:'Please wait before trying again.',
 invalid_request:'Please check your details, including your mobile number and country code.',
 quote_changed:'The consultation details have changed. Please review your choice again.',
 time_unavailable:'That time is no longer available. Please choose another time.',
 context_expired:'Please refresh this page. If you started payment, keep your saved booking and check its status.',
 checkout_in_progress:'A booking is already in progress in this browser. Please check that booking first.',
 request_conflict:'These details differ from the saved booking. Please check its status or contact the practice.',
 access_unavailable:'We cannot open this booking here. Please use your original browser tab or contact the practice. Do not pay again to resolve this.',
 receipt_unavailable:'Your saved booking could not be read. Please contact the practice before trying another payment.',
 receipt_conflict:'This browser has conflicting saved booking details. Please contact the practice before trying another payment.',
 storage_unavailable:'This browser cannot safely save your receipt. Allow site storage before starting payment.',
 invalid_response:'We could not safely read the response. Please try checking again.',
 payment_not_configured:'Online payment is not available for this booking. Your details are kept. Please choose another way to pay.',
 payment_method_unavailable:'That way of paying is not available. Please choose another.',
 payment_checking:'We’re checking your payment. Please do not pay again.',
 hold_ended:'The time held for you has run out. Please choose a time again.',
 payment_unavailable:'The payment window could not load. Your booking has been kept. Please check it before trying again.',
 verification_required:'Please verify your email address before continuing.',
 verification_incorrect:'That email code is not correct. Please check it and try again.',
 verification_expired:'That email code has expired. Please request a new code.',
 verification_locked:'Too many incorrect codes were entered. Please wait before requesting a new code.',
 verification_limit:'Please wait before requesting another email code.',
 verification_unavailable:'We could not send the email code right now. Please try again later.',
 verification_changed:'The email verification requirements have changed. Please verify your email again.',
 promise_changed:'The consultation details have changed. Please review your choice again.',
 meeting_required:'Please choose how you would like to meet.',
 meeting_unavailable:'That way of meeting is not available now. Please choose another.',
 turnstile_required:'Please complete the check below, then try again.',
 turnstile_unavailable:'Booking is unavailable just now. Please try again shortly.',
 // Chunk 04: the route when both are offered (A1, RD-88) and a child's booking (B4, RD-79).
 payment_choice_required:'Choose how you want to pay.',
 guardian_required:'A parent or guardian must book for a child and agree.',
 // Chunk 04, B3 (lane K's lookup by code and the private link; build map 11 §13 row K-6).
 lookup_unavailable:'We cannot send a code right now. Use the link in your confirmation, or call us.',
 lookup_expired:'Please ask for a new code to see your bookings.',
 link_unavailable:'This link no longer opens a booking. Ask for a code to see your bookings.',
 lookup_by_code:'Find your booking with a one-time code.',
 option_unavailable:'This option is not available. Please review your choice.',
};
// In the three booking languages (2.0.0-rc.3): how the customer is reached, the email address a website needs, where a
// payment stands, a change of terms, and what cancelling from the link or the code can meet. English stands above otherwise.
const spoken={
 en:{contact_unavailable:'We cannot reach you this way on this number. Please check it, or choose another way.',email:'Please enter your email address.'},
 hi:{contact_unavailable:'इस नंबर पर हम आपसे इस तरह संपर्क नहीं कर सकते। कृपया नंबर जाँचें, या कोई और तरीका चुनें।',email:'कृपया अपना ईमेल पता लिखें।',
  payment_checking:'हम आपका भुगतान जाँच रहे हैं। कृपया दोबारा भुगतान न करें।',hold_ended:'आपके लिए रखा गया समय खत्म हो गया है। कृपया फिर से समय चुनें।',
  promise_changed:'जानकारी बदल गई है। कृपया फिर से देखें।',please_wait:'कृपया थोड़ी देर बाद फिर कोशिश करें।',
  link_unavailable:'इस लिंक से अब बुकिंग नहीं खुलती। अपनी बुकिंग देखने के लिए कोड मँगाएँ।',lookup_expired:'अपनी बुकिंग देखने के लिए कृपया नया कोड मँगाएँ।'},
 'hi-Latn':{contact_unavailable:'Is number par hum aapse is tarah sampark nahin kar sakte. Kripya number check karein, ya koi aur tareeka chunein.',email:'Kripya apna email address likhein.',
  payment_checking:'Hum aapka payment check kar rahe hain. Kripya dobara payment na karein.',hold_ended:'Aapke liye rakha gaya samay khatam ho gaya hai. Kripya phir se samay chunein.',
  promise_changed:'Jaankari badal gayi hai. Kripya phir se dekhein.',please_wait:'Kripya thodi der baad phir koshish karein.',
  link_unavailable:'Is link se ab booking nahin khulti. Apni booking dekhne ke liye code mangaein.',lookup_expired:'Apni booking dekhne ke liye kripya naya code mangaein.'},
};
/** `language`: the page's (`en`, `hi` or `hi-Latn`); a message without words in it is said in English. */
export const messageFor=(error,language='en')=>{
 const word=error?.code==='invalid_details' && error.fields?.length===1 && error.fields[0]==='email'?'email':error?.code;
 const own=spoken[language] || spoken.en;
 return (Object.prototype.hasOwnProperty.call(own,word)?own[word]:messages[word])
  || 'We could not complete that check. Please try again shortly. If you started payment, check its status before paying again.';
};
// The names are those of the messages and the calendar file (message_pack.CALENDAR_WAYS).
const ways={
 en:{chat:'WhatsApp chat',whatsapp:'WhatsApp call',phone:'Phone call',ask:'How should we call you?',whatsapp_number:'WhatsApp number',phone_number:'Phone number'},
 hi:{chat:'व्हाट्सऐप चैट',whatsapp:'व्हाट्सऐप कॉल',phone:'फ़ोन कॉल',ask:'हम आपको कैसे कॉल करें?',whatsapp_number:'व्हाट्सऐप नंबर',phone_number:'फ़ोन नंबर'},
 'hi-Latn':{chat:'WhatsApp chat',whatsapp:'WhatsApp call',phone:'Phone call',ask:'Hum aapko kaise call karein?',whatsapp_number:'WhatsApp number',phone_number:'Phone number'},
};
/** The words of a chat and an audio call: `chat`, `whatsapp` and `phone` name the way, `ask` stands over the choice of
 * two channels, `whatsapp_number` and `phone_number` label the number field. */
export const wayWords=(language='en')=>ways[language] || ways.en;
/** A chat's or an audio call's name; '' for any other way (a website words those itself). `channel`: the booking's
 * `contact_channel`, or the one chosen. */
export const wayName=(meeting,channel,language)=>{
 const names=wayWords(language);
 return meeting==='chat'?names.chat:meeting==='phone'?channel==='whatsapp'?names.whatsapp:names.phone:'';
};
