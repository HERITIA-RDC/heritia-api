import type { AdminAccessType } from "../../generated/prisma/client.js";

export const DOCUMENT_MAX_SIZE_BYTES = 10 * 1024 * 1024;
export const DOCUMENT_MAX_FILES = 10;
export const MULTIPART_MAX_SIZE_BYTES = 55 * 1024 * 1024;

export interface DocumentRequirement {
  id: string;
  name: string;
  description: string;
  required: boolean;
}

function required(
  id: string,
  name: string,
  description: string,
): DocumentRequirement {
  return { id, name, description, required: true };
}

function optional(
  id: string,
  name: string,
  description: string,
): DocumentRequirement {
  return { id, name, description, required: false };
}

export const DOCUMENT_REQUIREMENTS: Record<AdminAccessType, readonly DocumentRequirement[]> = {
  HERITIA_ADMIN: [],
  SCHOOL_ADMIN: [
    required("school-registration", "Certificat d'enregistrement ou d'agrément", "Document officiel confirmant l'existence légale ou l'agrément de l'établissement scolaire."),
    required("school-operation-authorization", "Autorisation de fonctionnement", "Autorisation délivrée par l'autorité éducative compétente."),
    required("school-representative-letter", "Lettre de désignation du représentant", "Lettre officielle désignant la personne chargée du compte HERITIA."),
  ],
  UNIVERSITY_ADMIN: [
    required("university-accreditation", "Attestation de reconnaissance ou d'accréditation", "Attestation officielle confirmant la reconnaissance de l'établissement supérieur."),
    required("university-registration", "Certificat d'enregistrement", "Document officiel confirmant l'existence légale de l'établissement."),
    required("university-representative-letter", "Lettre de désignation de l'administrateur", "Lettre officielle désignant le représentant institutionnel autorisé."),
  ],
  MUSEUM_ADMIN: [
    required("museum-registration", "Certificat d'enregistrement ou de reconnaissance", "Document officiel confirmant l'existence ou la reconnaissance du musée."),
    optional("museum-operation-authorization", "Autorisation d'exploitation ou de gestion", "Autorisation de gestion du musée lorsqu'elle est applicable à sa situation."),
    required("museum-representative-letter", "Lettre de désignation du responsable", "Lettre désignant la personne autorisée à représenter le musée."),
  ],
  NATIONAL_PARK_ADMIN: [
    required("park-official-status", "Document attestant du statut officiel", "Acte ou document officiel attestant du statut de l'organisme ou du parc."),
    required("park-management-mandate", "Autorisation ou mandat de gestion", "Mandat délivré par l'autorité compétente pour la gestion du parc ou de l'organisme."),
    required("park-representative-letter", "Lettre de désignation du représentant", "Lettre désignant le représentant habilité à administrer l'espace HERITIA."),
  ],
  COMMUNITY_ADMIN: [
    required("community-recognition", "Document de reconnaissance de la communauté", "Document officiel ou statuts permettant d'identifier la communauté et son cadre d'activité."),
    required("community-governance", "Statuts ou mandat de gouvernance", "Document précisant la gouvernance et les responsabilités de la communauté."),
    required("community-representative-letter", "Lettre de désignation du représentant", "Décision ou lettre désignant la personne responsable du compte HERITIA."),
  ],
  TEACHER: [
    required("teacher-employment", "Attestation d'emploi ou de fonction", "Attestation récente délivrée par l'établissement où la personne enseigne."),
    required("teacher-qualification", "Diplôme ou certificat de qualification", "Document attestant d'une qualification professionnelle pertinente."),
    optional("teacher-affiliation", "Attestation de rattachement institutionnel", "A fournir uniquement si le rattachement n'est pas déjà établi par l'attestation d'emploi."),
  ],
  RESEARCHER: [
    optional("researcher-affiliation", "Attestation d'affiliation", "Attestation d'une université, d'un laboratoire ou d'un centre de recherche, lorsqu'elle existe."),
    required("researcher-qualification", "Diplôme ou preuve de qualification", "Document attestant des qualifications pertinentes pour le domaine de recherche."),
    required("researcher-project", "Présentation du domaine ou du projet de recherche", "Présentation synthétique du domaine étudié, du projet ou des travaux réalisés."),
  ],
  HISTORIAN: [
    optional("historian-qualification", "Diplôme ou attestation de qualification", "Qualification pertinente lorsqu'un tel document existe."),
    required("historian-cv", "CV professionnel ou académique", "CV présentant le parcours, les domaines d'étude et l'expérience pertinente."),
    required("historian-work-references", "Références de travaux historiques", "Références de publications, recherches, archives ou travaux historiques vérifiables."),
  ],
  ARCHAEOLOGIST: [
    required("archaeologist-qualification", "Diplôme ou attestation en archéologie", "Qualification en archéologie ou dans un domaine professionnel pertinent."),
    required("archaeologist-cv", "CV professionnel", "CV présentant l'expérience et les domaines d'intervention archéologiques."),
    required("archaeologist-activity-proof", "Justificatif de participation à des travaux", "Preuve d'affiliation ou de participation à des travaux archéologiques."),
  ],
  HERITAGE_PROFESSIONAL: [
    required("heritage-qualification", "Attestation de qualification ou de formation", "Document attestant d'une formation pertinente dans le domaine patrimonial."),
    required("heritage-experience", "Justificatif d'expérience professionnelle", "CV, attestation de service ou autre preuve d'expérience dans le patrimoine culturel."),
    optional("heritage-affiliation", "Attestation d'affiliation patrimoniale", "Rattachement à une institution patrimoniale lorsqu'il existe."),
  ],
  READING_PROFESSIONAL: [
    optional("reading-qualification", "Attestation de formation pertinente", "Formation en bibliothéconomie, archives, édition, médiation du livre ou domaine associé."),
    required("reading-experience", "CV ou justificatif d'expérience", "Document présentant l'expérience dans la lecture, les archives, l'édition ou la médiation."),
    required("reading-work-references", "Références d'activités ou de projets", "Références de projets, ateliers, publications ou actions de médiation réalisés."),
  ],
  HISTORY_CULTURE_PROFESSIONAL: [
    optional("culture-qualification", "Attestation de qualification ou de formation", "Formation pertinente en histoire, culture, médiation ou transmission de la mémoire."),
    required("culture-experience", "CV ou justificatif d'expérience", "Document présentant l'expérience professionnelle ou communautaire pertinente."),
    required("culture-work-references", "Références de travaux ou projets culturels", "Références de projets, productions, recherches ou activités de transmission culturelle."),
  ],
};
