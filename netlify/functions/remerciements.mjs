// Fonction planifiée : chaque matin, envoie un courriel de remerciement aux clients
// dont l'événement (dernière journée de location) a eu lieu la veille.
// Les événements sont enregistrés par square-webhook.mjs dans le magasin Blobs « remerciements ».
import { getStore } from "@netlify/blobs";
import { courrielRemerciement } from "../lib/remerciement.mjs";

// 15 h UTC = 10 h à Montréal l'hiver (11 h l'été)
export const config = { schedule: "0 15 * * *" };

const SQUARE_TOKEN = process.env.SQUARE_ACCESS_TOKEN || process.env.SQUARE_TOKEN;
const SQUARE_ENV = process.env.SQUARE_ENV || process.env.SQUARE_ENVIRONMENT;
const SQUARE_BASE = SQUARE_ENV === "production"
  ? "https://connect.squareup.com"
  : "https://connect.squareupsandbox.com";

// Date (AAAA-MM-JJ) à Montréal, décalée de n jours
function dateMontreal(decalageJours = 0) {
  const d = new Date(Date.now() + decalageJours * 86400000);
  return d.toLocaleDateString("en-CA", { timeZone: "America/Toronto" });
}

// Réservation entièrement remboursée dans Square = annulée : on n'écrit pas au client
async function annulee(paymentId) {
  if (!paymentId || !SQUARE_TOKEN) return false;
  try {
    const r = await fetch(`${SQUARE_BASE}/v2/payments/${paymentId}`, {
      headers: { Authorization: `Bearer ${SQUARE_TOKEN}`, "Square-Version": "2025-01-23" },
    });
    if (!r.ok) return false; // en cas de doute, on envoie quand même
    const { payment } = await r.json();
    const total = payment?.total_money?.amount || 0;
    const rembourse = payment?.refunded_money?.amount || 0;
    return payment?.status === "CANCELED" || (total > 0 && rembourse >= total);
  } catch {
    return false;
  }
}

export default async () => {
  const store = getStore("remerciements");
  const hier = dateMontreal(-1);
  const limite = dateMontreal(-7); // si une journée a été manquée, on rattrape jusqu'à 7 jours, pas plus

  const { blobs } = await store.list();
  let envoyes = 0, ignores = 0, erreurs = 0;

  for (const { key } of blobs) {
    const dateFin = key.slice(0, 10);
    if (dateFin > hier) continue;                       // événement pas encore passé
    if (dateFin < limite) { await store.delete(key); ignores++; continue; } // trop vieux : on laisse tomber

    const r = await store.get(key, { type: "json" });
    if (!r?.courriel) { await store.delete(key); continue; }

    if (await annulee(r.payment_id)) {
      console.log(`Remerciement annulé (remboursé) : ${r.nom} ${dateFin}`);
      await store.delete(key); ignores++; continue;
    }

    const { sujet, html, texte } = courrielRemerciement(r);
    const copie = (process.env.COURRIEL_COPIE || "info@showpac.com").split(",").map((x) => x.trim()).filter(Boolean);
    const envoi = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.COURRIEL_EXPEDITEUR || "ShowPAC <info@showpac.com>",
        to: [r.courriel],
        bcc: copie,                 // Pierre reçoit une copie de chaque remerciement
        reply_to: "info@showpac.com",
        subject: sujet,
        html,
        text: texte,
      }),
    });

    if (envoi.ok) {
      await store.delete(key);
      envoyes++;
      console.log(`Remerciement envoyé : ${r.nom} <${r.courriel}> (${r.langue}) événement du ${dateFin}`);
    } else {
      erreurs++; // on garde l'entrée : nouvel essai demain
      console.error(`Erreur Resend (remerciement ${r.courriel}) :`, await envoi.text());
    }
  }

  console.log(`Remerciements ${hier} — envoyés : ${envoyes}, ignorés : ${ignores}, erreurs : ${erreurs}, en attente : ${blobs.length - envoyes - ignores - erreurs}`);
};
