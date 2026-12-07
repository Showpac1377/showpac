// Courriel de remerciement envoyé au client le lendemain de son événement.
// Utilisé par netlify/functions/remerciements.mjs. Langue : "fr" ou "en".
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const TEXTES = {
  fr: {
    sujet: "Merci pour hier ! 🎤 – Location Karaoké Showpac",
    bandeau: "Merci d’avoir chanté avec nous !",
    bonjour: (p) => `Bonjour ${p},`,
    merci: "Un gros merci d’avoir choisi ShowPAC pour votre événement d’hier. On espère que vos invités ont chanté (même faux !) et que la soirée a été à la hauteur.",
    avis: "Si vous avez deux minutes, un avis Google nous aiderait énormément. C’est grâce à vous que d’autres familles et entreprises nous découvrent.",
    bouton: "Laisser un avis Google",
    retour: "Un commentaire, une suggestion ? Répondez simplement à ce courriel, Pierre le lit personnellement.",
    prochaine: "Et pour votre prochain party, de bureau ou de famille, gardez nos coordonnées sous la main :",
    salut: "Au plaisir de vous refaire chanter !",
    livraison: "Livraison gratuite à moins de 25 km de Châteauguay",
    lang: "fr",
  },
  en: {
    sujet: "Thanks for last night! 🎤 – Showpac Karaoke Rentals",
    bandeau: "Thanks for singing with us!",
    bonjour: (p) => `Hi ${p},`,
    merci: "A big thank you for choosing ShowPAC for your event yesterday. We hope your guests sang their hearts out (in tune or not!) and that the party was everything you hoped for.",
    avis: "If you have two minutes, a Google review would mean a lot to us. It’s how other families and businesses find us.",
    bouton: "Leave a Google review",
    retour: "Any comments or suggestions? Just reply to this email, Pierre reads every one personally.",
    prochaine: "And for your next party, at the office or with family, keep our contact info handy:",
    salut: "Hope to see you on the mic again soon!",
    livraison: "Free delivery within 25 km of Châteauguay",
    lang: "en",
  },
};

export function courrielRemerciement({ nom, langue }) {
  const t = TEXTES[langue === "en" ? "en" : "fr"];
  const prenom = String(nom || "").trim().split(/\s+/)[0] || "";
  const lienAvis = process.env.GOOGLE_AVIS_URL || "";

  const html = `<!doctype html>
<html lang="${t.lang}"><body style="margin:0;background:#f7f5f1;font-family:Arial,Helvetica,sans-serif">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f5f1;padding:24px 12px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden">
        <tr><td style="background:#1b5e4f;padding:24px 28px">
          <div style="color:#f2b705;font-size:13px;letter-spacing:2px;text-transform:uppercase">ShowPAC · Karaoké &amp; animation</div>
          <div style="color:#ffffff;font-size:22px;font-weight:700;margin-top:6px">${esc(t.bandeau)}</div>
        </td></tr>
        <tr><td style="padding:28px;font-size:15px;line-height:1.55;color:#1f1f1f">
          <p style="margin:0 0 16px">${esc(t.bonjour(prenom))}</p>
          <p style="margin:0 0 16px">${esc(t.merci)}</p>
          ${lienAvis ? `<p style="margin:0 0 16px">${esc(t.avis)}</p>
          <p style="margin:0 0 20px"><a href="${esc(lienAvis)}" style="display:inline-block;background:#f2b705;color:#1f1f1f;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:8px">⭐ ${esc(t.bouton)}</a></p>` : ""}
          <p style="margin:0 0 16px">${esc(t.retour)}</p>
          <p style="margin:0 0 8px">${esc(t.prochaine)}</p>
          <table role="presentation" cellpadding="0" cellspacing="0" style="border-left:3px solid #f2b705;padding-left:14px;font-size:14px;line-height:1.6">
            <tr><td style="padding-left:14px">
              <strong>Pierre Champoux</strong><br>
              Location Karaoké Showpac – Les Productions PAC<br>
              📞 <a href="tel:+14506995914" style="color:#1b5e4f">(450) 699-5914</a><br>
              ✉️ <a href="mailto:info@showpac.com" style="color:#1b5e4f">info@showpac.com</a><br>
              🌐 <a href="https://showpac.com${t.lang === "en" ? "/en.html" : ""}" style="color:#1b5e4f">showpac.com</a><br>
              <span style="color:#6b6b6b">${esc(t.livraison)}</span>
            </td></tr>
          </table>
          <p style="margin:20px 0 0">${esc(t.salut)}</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;

  const texte = [
    t.bonjour(prenom), "",
    t.merci, "",
    ...(lienAvis ? [t.avis, lienAvis, ""] : []),
    t.retour, "",
    t.prochaine,
    "Pierre Champoux",
    "Location Karaoké Showpac – Les Productions PAC",
    "(450) 699-5914",
    "info@showpac.com",
    "showpac.com" + (t.lang === "en" ? "/en.html" : ""),
    t.livraison, "",
    t.salut,
  ].join("\n");

  return { sujet: t.sujet, html, texte };
}
