// Default message templates per language. {title} {price} {shipto} {name}
window.FRS_TEMPLATES = {
  en: 'Hi! Is the “{title}” ({price}) still available? Could you ship it to {shipto}? I can pay by PayPal or bank transfer. Thanks! {name}',
  de: 'Hallo! Ist „{title}“ ({price}) noch verfügbar? Könnten Sie es nach {shipto} versenden? Ich zahle per PayPal oder Überweisung. Danke! {name}',
  it: 'Ciao! „{title}“ ({price}) è ancora disponibile? Potresti spedirlo in {shipto}? Posso pagare con PayPal o bonifico. Grazie! {name}',
  fr: 'Bonjour ! « {title} » ({price}) est-il toujours disponible ? Pourriez-vous l’envoyer en {shipto} ? Je peux payer par PayPal ou virement. Merci ! {name}',
  es: '¡Hola! ¿Sigue disponible «{title}» ({price})? ¿Podrías enviarlo a {shipto}? Puedo pagar por PayPal o transferencia. ¡Gracias! {name}',
  pt: 'Olá! «{title}» ({price}) ainda está disponível? Pode enviar para {shipto}? Posso pagar por PayPal ou transferência. Obrigado! {name}',
  nl: 'Hoi! Is „{title}” ({price}) nog beschikbaar? Kun je het naar {shipto} verzenden? Ik kan betalen via PayPal of overboeking. Bedankt! {name}',
  pl: 'Dzień dobry! Czy „{title}” ({price}) jest nadal dostępne? Czy może Pan/Pani wysłać do {shipto}? Mogę zapłacić PayPalem lub przelewem. Dziękuję! {name}',
  cs: 'Dobrý den! Je „{title}“ ({price}) ještě k dispozici? Mohl(a) byste to poslat do {shipto}? Zaplatím přes PayPal nebo převodem. Děkuji! {name}',
  sk: 'Dobrý deň! Je „{title}“ ({price}) ešte k dispozícii? Mohli by ste to poslať do {shipto}? Zaplatím cez PayPal alebo prevodom. Ďakujem! {name}',
  sl: 'Pozdravljeni! Je „{title}“ ({price}) še na voljo? Bi lahko poslali v {shipto}? Plačam lahko prek PayPala ali z nakazilom. Hvala! {name}',
  hr: 'Pozdrav! Je li „{title}” ({price}) još dostupno? Možete li poslati u {shipto}? Mogu platiti PayPalom ili uplatom na račun. Hvala! {name}',
  sr: 'Zdravo! Da li je „{title}” ({price}) još dostupno? Možete li da pošaljete u {shipto}? Mogu da platim PayPal-om ili uplatom. Hvala! {name}',
  hu: 'Szia! Elérhető még a(z) „{title}” ({price})? Tudnád küldeni ide: {shipto}? Fizethetek PayPallal vagy átutalással. Köszönöm! {name}',
  ro: 'Bună! Mai este disponibil „{title}” ({price})? Îl puteți trimite în {shipto}? Pot plăti prin PayPal sau transfer bancar. Mulțumesc! {name}',
  bg: 'Здравейте! Наличен ли е още „{title}“ ({price})? Може ли да го изпратите до {shipto}? Мога да платя с PayPal или банков превод. Благодаря! {name}',
  el: 'Γεια σας! Είναι ακόμα διαθέσιμο το «{title}» ({price}); Μπορείτε να το στείλετε στην {shipto}; Μπορώ να πληρώσω με PayPal ή τραπεζική μεταφορά. Ευχαριστώ! {name}',
  sv: 'Hej! Finns ”{title}” ({price}) kvar? Kan du skicka till {shipto}? Jag kan betala med PayPal eller banköverföring. Tack! {name}',
  da: 'Hej! Er “{title}” ({price}) stadig til salg? Kan du sende den til {shipto}? Jeg kan betale med PayPal eller bankoverførsel. Tak! {name}',
  no: 'Hei! Er «{title}» ({price}) fortsatt ledig? Kan du sende den til {shipto}? Jeg kan betale med PayPal eller bankoverføring. Takk! {name}',
  fi: 'Hei! Onko ”{title}” ({price}) vielä myynnissä? Voisitko lähettää sen maahan {shipto}? Voin maksaa PayPalilla tai tilisiirrolla. Kiitos! {name}',
  et: 'Tere! Kas „{title}“ ({price}) on veel saadaval? Kas saaksite saata riiki {shipto}? Saan maksta PayPaliga või pangaülekandega. Aitäh! {name}',
  lv: 'Sveiki! Vai „{title}” ({price}) vēl ir pieejams? Vai varat nosūtīt uz {shipto}? Varu samaksāt ar PayPal vai pārskaitījumu. Paldies! {name}',
  lt: 'Laba diena! Ar „{title}“ ({price}) dar parduodamas? Ar galėtumėte išsiųsti į {shipto}? Galiu sumokėti PayPal arba pavedimu. Ačiū! {name}',
};
window.FRS_LANG_NAMES = { en: 'English', de: 'Deutsch', it: 'Italiano', fr: 'Français', es: 'Español', pt: 'Português', nl: 'Nederlands', pl: 'Polski', cs: 'Čeština', sk: 'Slovenčina', sl: 'Slovenščina', hr: 'Hrvatski', sr: 'Srpski', hu: 'Magyar', ro: 'Română', bg: 'Български', el: 'Ελληνικά', sv: 'Svenska', da: 'Dansk', no: 'Norsk', fi: 'Suomi', et: 'Eesti', lv: 'Latviešu', lt: 'Lietuvių' };
window.FRS_CC_LANG = { AT: 'de', DE: 'de', CH: 'de', LU: 'fr', LI: 'de', IT: 'it', SM: 'it', MT: 'en', FR: 'fr', BE: 'fr', MC: 'fr', ES: 'es', AD: 'es', PT: 'pt', NL: 'nl', PL: 'pl', CZ: 'cs', SK: 'sk', SI: 'sl', HR: 'hr', BA: 'hr', RS: 'sr', ME: 'sr', HU: 'hu', RO: 'ro', MD: 'ro', BG: 'bg', GR: 'el', CY: 'el', SE: 'sv', DK: 'da', NO: 'no', FI: 'fi', EE: 'et', LV: 'lv', LT: 'lt', GB: 'en', IE: 'en', IS: 'en', AL: 'en', MK: 'en', XK: 'en' };
