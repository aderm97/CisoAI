/**
 * CisoAI Branding Configuration
 * 
 * Centralized source of truth for all brand-related constants.
 * Update this file to rebrand the application.
 */

export const BRAND = {
    name: "CisoAI",
    fullName: "CisoAI Security Platform",
    tagline: "AI-First Security Operations Platform",
    version: "2.5.0",
    email: {
        placeholder: "operator@cisoai.com",
        admin: "admin@cisoai.com",
        analyst: "analyst@cisoai.com",
    },
    logo: {
        path: "/logo.svg",
        alt: "CisoAI Logo",
    },
    meta: {
        title: "CisoAI - War Room",
        description: "CisoAI - AI-First Security Operations Platform",
    },
} as const;

export type Brand = typeof BRAND;
