"use strict";
// Pagini de text. Doar ce face site-ul de fapt; nimic inventat.
const INVITE = "https://discord.gg/regatulcenusii";
window.CRONICA_PAGES = {
  despre: { title: "Despre noi", blocks: [
    ["p", "Cronica Cenușii e o listă de servere de Discord. Fiecare server e trimis de oamenii care îl țin și intră în listă după ce un om din echipă îl aprobă."],
    ["p", "Site-ul aparține Regatului Cenușii, comunitatea din care a pornit. Regatul apare primul, marcat ca server oficial, separat de celelalte."],
    ["h", "Cum funcționează"],
    ["p", "Numele, sigla și numărul de membri vin direct de la Discord, pe baza invitației. Nu le scrie nimeni de mână, deci nu pot fi umflate."],
  ] },
  regulament: { title: "Regulament", blocks: [
    ["p", "Ca un server să intre în listă, trebuie să respecte regulile de mai jos. Echipa poate respinge sau scoate un server care nu le respectă."],
    ["ul", ["Invitația trebuie să fie validă și să nu expire.", "Descrierea spune cinstit ce e serverul. Fără promisiuni false și fără înșelătorii.", "Fără conținut adult, ură, hărțuire sau violență.", "Fără spam: o singură invitație, în câmpul ei, nu în descriere.", "Serverul trebuie să respecte Condițiile de utilizare Discord.", "Un server apare o singură dată."]],
    ["p", "Dacă vezi un server care încalcă regulile, folosește butonul „Raportează” de pe pagina lui."],
  ] },
  confidentialitate: { title: "Confidențialitate", blocks: [
    ["p", "Site-ul nu are conturi și nu cere date personale ca să-l folosești."],
    ["h", "Ce se păstrează"],
    ["ul", ["La trimiterea unui server: invitația, descrierea, categoria, etichetele și site-ul, plus datele publice ale serverului de la Discord.", "La o raportare: motivul, textul scris de tine și o amprentă (hash) a adresei tale, ca să nu poți trimite aceeași raportare de mai multe ori. Adresa în sine nu se păstrează.", "Pentru limitarea spamului, adresa se ține scurt în memorie, nu în baza de date."]],
    ["h", "Imagini și linkuri"],
    ["p", "Siglele serverelor se încarcă de la Discord, deci Discord vede că le ceri. Linkurile de invitație duc pe Discord, care are propria politică."],
    ["p", "Ca să ceri ștergerea unui server trimis de tine, scrie-ne pe Discord (vezi Contact)."],
  ] },
  termeni: { title: "Termeni și condiții", blocks: [
    ["p", "Folosind site-ul, ești de acord cu regulile de mai jos."],
    ["ul", ["Fiecare server răspunde de ce postează și de ce se întâmplă în el. Cronica Cenușii nu e afiliată cu Discord și nu garantează serverele din listă.", "Poți trimite doar un server pe care îl administrezi sau ești împuternicit să îl prezinți.", "Echipa poate respinge, edita descrierea sau scoate orice server, fără preaviz.", "Listarea e gratuită. Nu există plăți pe site.", "Site-ul se poate schimba sau opri oricând."]],
  ] },
  faq: { title: "Ajutor și întrebări", blocks: [
    ["h", "Cum îmi adaug serverul?"],
    ["p", "Apasă „Adaugă serverul tău”, pune invitația, alege categoria și scrie o descriere. Apare după aprobare."],
    ["h", "Cât durează aprobarea?"],
    ["p", "Depinde de când ajunge cineva din echipă la ea. Nu promitem un termen."],
    ["h", "De ce a fost respins serverul meu?"],
    ["p", "Motivul se scrie la respingere. Poți retrimite serverul după ce îl rezolvi."],
    ["h", "Invitația mea e permanentă?"],
    ["p", "Folosește o invitație care nu expiră. Dacă una nu mai merge, serverul nu mai apare în listă."],
    ["h", "Cum raportez un server?"],
    ["p", "Deschide pagina serverului și apasă „Raportează”. Alegi motivul și, dacă vrei, adaugi o explicație."],
  ] },
  contact: { title: "Contact", blocks: [
    ["p", "Ne găsești pe serverul oficial, Regatul Cenușii. Pentru ștergerea sau modificarea unui server, scrie acolo unui om din echipă."],
    ["link", INVITE, "Intră pe Regatul Cenușii"],
  ] },
};
