// Page de test du courriel de remerciement, sans paiement.
//   https://showpac.com/api/test-remerciement?courriel=champ1377@gmail.com&langue=fr
// 1) envoie le remerciement tout de suite à l'adresse donnée;
// 2) inscrit un faux événement daté d'hier : la tâche du matin (remerciements.mjs) l'enverra demain vers 10 h.
// Sécurité (dépôt public) : seules les adresses de la liste ci-dessous sont acceptées.
import { getStore } from "@netlify/blobs";
import { courrielRemerciement } from "../lib/remerciement.mjs";

export const config = { path: "/api/test-remerciement" };

const AUTORISES = ["champ1377@gmail.com", "info@showpac.com"];

export default async (req) => {
  const url = new URL(req.url);
  const courriel = (url.searchParams.get("courriel") || "").trim().toLowerCase();
  const langue = url.searchParams.get("langue") === "en" ? "en" : "fr";
  const page = (msg) => new Response(`<meta charset="utf-8"><body style="font-family:Arial;padding:24px;font-size:16px">${msg}</body>`,
    { headers: { "Content-Type": "text/html; charset=utf-8" } });

  if (!AUTORISES.includes(courriel)) {
    return page(`Adresse non autorisée pour le test. Utilisez : ${AUTORISES.join(" ou ")}`);
  }

  const nom = langue === "en" ? "Test Client" : "Client Test";
  const { sujet, html, texte } = courrielRemerciement({ nom, langue });
  const envoi = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.COURRIEL_EXPEDITEUR || "ShowPAC <info@showpac.com>",
      to: [courriel],
      reply_to: "info@showpac.com",
      subject: "[TEST] " + sujet,
      html,
      text: texte,
    }),
  });
  if (!envoi.ok) return page(`❌ Erreur d'envoi Resend : ${await envoi.text()}`);

  // Faux événement d'hier pour tester la tâche du matin
  const hier = new Date(Date.now() - 86400000).toLocaleDateString("en-CA", { timeZone: "America/Toronto" });
  await getStore("remerciements").setJSON(`${hier}_test-${langue}-${Date.now()}`, {
    nom, courriel, langue, date_fin: hier, forfait: "TEST", payment_id: "",
  });

  return page(`✅ Courriel de remerciement (${langue === "en" ? "anglais" : "français"}) envoyé à <b>${courriel}</b>.<br><br>
    Un faux événement daté d'hier (${hier}) a aussi été inscrit : vous devriez recevoir un 2<sup>e</sup> remerciement demain vers 10 h,
    envoyé par la tâche automatique du matin.`);
};
