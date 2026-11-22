// ─────────────────────────────────────────────────────────────────────────────
// src/modules/auth/auth.routes.ts — Routes du module Authentication
// ─────────────────────────────────────────────────────────────────────────────

import { Router } from "express";
import { AuthController } from "./auth.controller.js";
import { authenticate } from "../../middlewares/authenticate.js";

const router = Router();

// ── Routes publiques ──────────────────────────────────────────────────────────
router.post("/register", AuthController.register);
router.post("/login", AuthController.login);
router.post("/refresh", AuthController.refresh);
router.post("/logout", AuthController.logout);
router.post("/verify-email", AuthController.verifyEmail);
router.post("/forgot-password", AuthController.forgotPassword);
router.post("/reset-password", AuthController.resetPassword);

// ── Routes protégées ──────────────────────────────────────────────────────────
router.get("/me", authenticate, AuthController.getMe);
router.post("/change-password", authenticate, AuthController.changePassword);

export { router as authRouter };
