// Square appelle cette fonction quand un paiement change de statut.
// Paiement complété → on lit la commande → on envoie le courriel via Resend.
import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";
import { courrielConfirmation } from "../lib/email-template.mjs";

// Noms de variables à confirmer avec netlify/lib/square.js
const SQUARE_TOKEN = process.env.SQUARE_ACCESS_TOKEN || process.env.SQUARE_TOKEN;
const SQUARE_ENV = process.env.SQUARE_ENV || process.env.SQUARE_ENVIRONMENT;
const SQUARE_BASE = SQUARE_ENV === "production"
  ? "https://connect.squareup.com"
  : "https://connect.squareupsandbox.com";

export const config = { path: "/api/square-webhook" };

function signatureValide(raw, signature) {
  const attendu = crypto
    .createHmac("sha256", process.env.SQUARE_WEBHOOK_SIGNATURE_KEY)
    .update(process.env.SQUARE_WEBHOOK_URL + raw)
    .digest("base64");
  const a = Buffer.from(signature || "");
  const b = Buffer.from(attendu);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// --- Avis interne à Pierre ----------------------------------------------------
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const dollars = (m) => (m ? (m.amount / 100).toLocaleString("fr-CA", { style: "currency", currency: m.currency || "CAD" }) : "");
const jour = (iso) => { const d = new Date(`${iso}T12:00:00`); return isNaN(d) ? iso : d.toLocaleDateString("fr-CA", { weekday: "long", day: "numeric", month: "long", year: "numeric" }); };

function avisPierre(m, payment, order, det = {}) {
  const acompte = m.mode === "acompte";
  const lignes = [
    ["Client", m.nom], ["Courriel", m.courriel], ["Téléphone", m.telephone],
    ["Forfait", m.forfait], ["Date", jour(m.date_evenement)], ["Adresse", m.adresse],
    ["Type d’événement", m.type_evenement], ["Invités", m.invites],
    [acompte ? "Dépôt payé" : "Payé au complet", dollars(payment.total_money)],
    ["Total estimé", acompte ? m.total_estime : ""],
    ["Solde à percevoir", det.solde],
    ["Mode de paiement", det.mode],
    ["Langue du client", det.langue],
    ["Extras cochés", det.extras || (det.mode ? "Aucun" : "")],
    ["Protection Tranquillité", det.protection],
    ["Journées supplémentaires", det.jours_sup],
    ["Options de livraison", det.livraison],
    ["Distance", det.distance],
    ["Contact sur place", det.contact_sur_place],
    ["DJ/MC demandé", det.djmc],
    ["Entreprise", det.entreprise],
    ["Solde sur facture", det.facture_solde],
    ["Adresse de facturation", det.facturation],
    ["Informations supplémentaires du client", det.infos],
    ["Notes", payment.note],
  ].filter(([, v]) => v);
  const articles = (order?.line_items || []).map((l) => `${l.name} — ${dollars(l.base_price_money)}`);
  const calcul = Array.isArray(det.lignes) ? det.lignes.map(([n, v]) => `${n} — ${v}`).concat(det.total ? [`TOTAL — ${det.total}`] : []) : [];
  const sujet = `Nouvelle réservation : ${m.forfait} — ${jour(m.date_evenement)} — ${m.nom}`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#171A20">
  <h2 style="margin:0 0 12px">Nouvelle réservation payée ${acompte ? "(dépôt)" : "(au complet)"}</h2>
  <table cellpadding="6" style="border-collapse:collapse">${lignes.map(([k, v]) => `<tr><td style="color:#6B6F76">${esc(k)}</td><td style="white-space:pre-line"><b>${esc(v)}</b></td></tr>`).join("")}</table>
  ${calcul.length ? `<p style="margin:16px 0 4px;color:#6B6F76">Calcul complet de la réservation :</p><ul style="margin:0">${calcul.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>` : ""}
  ${articles.length ? `<p style="margin:16px 0 4px;color:#6B6F76">Détail de la commande Square :</p><ul style="margin:0">${articles.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>` : ""}
  <p style="margin-top:16px;color:#6B6F76">Répondez à ce courriel pour écrire directement au client.</p></div>`;
  const texte = [ "Nouvelle réservation payée", "", ...lignes.map(([k, v]) => `${k} : ${v}`), "", ...(calcul.length ? ["Calcul complet :", ...calcul, ""] : []), ...articles ].join("\n");
  return { sujet, html, texte };
}

export default async (req) => {
  const raw = await req.text();
  if (!signatureValide(raw, req.headers.get("x-square-hmacsha256-signature"))) {
    return new Response("Signature invalide", { status: 401 });
  }

  const event = JSON.parse(raw);
  const payment = event?.data?.object?.payment;
  if (!event.type?.startsWith("payment.") || payment?.status !== "COMPLETED" || !payment.order_id) {
    return new Response("Ignoré");
  }

  // Square peut envoyer le même paiement plusieurs fois (reprises, remboursements…)
  const envoyes = getStore("confirmations-envoyees");
  if (await envoyes.get(payment.id)) return new Response("Déjà envoyé");
  // Square envoie souvent plusieurs avis pour le même paiement, presque en même temps
  // (payment.created, payment.updated…). On « réserve » le paiement tout de suite pour
  // qu'un seul envoi parte; en cas d'erreur, on libère pour que Square puisse réessayer.
  await envoyes.set(payment.id, "en cours " + new Date().toISOString());
  const echec = async (texte) => { try { await envoyes.delete(payment.id); } catch {} return new Response(texte, { status: 500 }); };

  const r = await fetch(`${SQUARE_BASE}/v2/orders/${payment.order_id}`, {
    headers: {
      Authorization: `Bearer ${SQUARE_TOKEN}`,
      "Square-Version": "2025-01-23",
    },
  });
  if (!r.ok) {
    console.error("Commande introuvable :", await r.text());
    return echec("Erreur Square"); // Square réessaiera
  }
  const { order } = await r.json();
  const m = order?.metadata;

  // Ventes Square qui ne viennent pas du site (ex. paiement en personne) : on ignore
  if (!m?.courriel) return new Response("Pas une réservation du site");

  // Paiement d'une facture (page payer.html) : reçu simple au client + avis à Pierre
  if (m.type === "facture") {
    const en = m.langue === "en";
    const paye = dollars(payment.total_money);
    const lignes = [["Client", m.nom], ["Entreprise", m.entreprise], ["Courriel", m.courriel], ["Téléphone", m.telephone],
      ["Facture", m.description], ["Montant de la facture", m.montant_facture], ["Total payé (frais inclus)", paye]].filter(([, v]) => v);
    const envois = [
      { from: process.env.COURRIEL_EXPEDITEUR || "ShowPAC <info@showpac.com>", to: [m.courriel], reply_to: "info@showpac.com",
        subject: en ? `Payment received — ${m.description}` : `Paiement reçu — ${m.description}`,
        html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#171A20;max-width:560px">
  <h2 style="margin:0 0 12px">${en ? "Thank you, your payment is received." : "Merci, votre paiement est reçu."}</h2>
  <p>${esc(en ? `Hi ${m.nom}, we received your payment of ${paye} for: ${m.description}.` : `Bonjour ${m.nom}, nous avons bien reçu votre paiement de ${paye} pour : ${m.description}.`)}</p>
  <p>${en ? "Square also sends you a receipt by email. Questions? Call Pierre at (450) 699-5914 or reply to this email." : "Square vous envoie aussi un reçu par courriel. Une question? Appelez Pierre au (450) 699-5914 ou répondez à ce courriel."}</p>
  <p style="color:#6B6F76">ShowPAC — Les Productions PAC</p></div>`,
        text: en ? `Thank you ${m.nom}, we received your payment of ${paye} for: ${m.description}. Questions? (450) 699-5914`
                 : `Merci ${m.nom}, nous avons bien reçu votre paiement de ${paye} pour : ${m.description}. Une question? (450) 699-5914` },
      { from: process.env.COURRIEL_AVIS_EXPEDITEUR || "Réservations ShowPAC <reservations@showpac.com>",
        to: (process.env.COURRIEL_COPIE || "info@showpac.com").split(",").map((x) => x.trim()).filter(Boolean), reply_to: m.courriel,
        subject: `Facture payée : ${m.description} — ${m.nom} — ${paye}`,
        html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#171A20"><h2 style="margin:0 0 12px">Facture payée par carte</h2>
  <table cellpadding="6" style="border-collapse:collapse">${lignes.map(([k, v]) => `<tr><td style="color:#6B6F76">${esc(k)}</td><td><b>${esc(v)}</b></td></tr>`).join("")}</table>
  <p style="margin-top:16px;color:#6B6F76">Répondez à ce courriel pour écrire directement au client.</p></div>`,
        text: ["Facture payée par carte", "", ...lignes.map(([k, v]) => `${k} : ${v}`)].join("\n") },
    ];
    const r1 = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify(envois[0]) });
    if (!r1.ok) { console.error("Erreur Resend (reçu facture) :", await r1.text()); return echec("Erreur d'envoi"); }
    try {
      const r2 = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify(envois[1]) });
      if (!r2.ok) console.error("Erreur Resend (avis facture) :", await r2.text());
    } catch (e) { console.error("Avis facture :", e.message); }
    await envoyes.set(payment.id, new Date().toISOString());
    return new Response("OK");
  }

  const { sujet, html, texte } = courrielConfirmation({ ...m, total: payment.total_money });

  const envoi = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
   from: process.env.COURRIEL_EXPEDITEUR || "ShowPAC <info@showpac.com>",
      to: [m.courriel],
      reply_to: "info@showpac.com",
      subject: sujet,
      html,
      text: texte,
    }),
  });

  if (!envoi.ok) {
    console.error("Erreur Resend :", await envoi.text());
    return echec("Erreur d'envoi"); // Square réessaiera
  }

  let det = {};
  if (order?.reference_id) {
    try { det = (await getStore("reservations").get(order.reference_id, { type: "json" })) || {}; }
    catch (e) { console.error("Blobs (détails réservation) :", e.message); }
  }

  // Courriel de remerciement du lendemain : on note l'événement pour remerciements.mjs.
  // Date retenue = dernière journée de location (date + journées supplémentaires).
  try {
    const fin = new Date(`${m.date_evenement}T12:00:00Z`);
    fin.setUTCDate(fin.getUTCDate() + (parseInt(det.jours_sup, 10) || 0));
    const dateFin = fin.toISOString().slice(0, 10);
    await getStore("remerciements").setJSON(`${dateFin}_${payment.id}`, {
      nom: m.nom,
      courriel: m.courriel,
      langue: (det.langue === "Anglais" || /CLIENT ANGLOPHONE/.test(payment.note || "")) ? "en" : "fr",
      date_fin: dateFin,
      forfait: m.forfait,
      payment_id: payment.id,
    });
  } catch (e) {
    console.error("Blobs (remerciement) :", e.message);
  }

  // Avis séparé pour Pierre : autre expéditeur et sujet clair, pour qu'il ne soit pas
  // classé comme « envoyé par moi-même » ni caché par la messagerie.
  try {
    const avis = avisPierre(m, payment, order, det);
    const dest = (process.env.COURRIEL_COPIE || "info@showpac.com").split(",").map((x) => x.trim()).filter(Boolean);
    const r2 = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.COURRIEL_AVIS_EXPEDITEUR || "Réservations ShowPAC <reservations@showpac.com>",
        to: dest,
        reply_to: m.courriel,
        subject: avis.sujet,
        html: avis.html,
        text: avis.texte,
      }),
    });
    if (!r2.ok) console.error("Erreur Resend (avis Pierre) :", await r2.text());
  } catch (e) {
    console.error("Avis Pierre :", e.message);
  }

  await envoyes.set(payment.id, new Date().toISOString());
  return new Response("OK");
};
