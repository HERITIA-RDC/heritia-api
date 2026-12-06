// ─────────────────────────────────────────────────────────────────────────────
// src/modules/auth/auth.controller.ts — Contrôleur des routes d'authentification
// ─────────────────────────────────────────────────────────────────────────────
// Le contrôleur gère HTTP uniquement : parsing de la request, appel au service,
// formatage de la réponse. Pas de logique métier ici.
// ─────────────────────────────────────────────────────────────────────────────

import type { Request, Response, NextFunction } from "express";
import { AuthService } from "./auth.service.js";
import {
  RegisterSchema,
  LoginSchema,
  RefreshSchema,
  ForgotPasswordSchema,
  ResetPasswordSchema,
  VerifyEmailSchema,
  ChangePasswordSchema,
} from "./auth.schema.js";
import { sendSuccess } from "../../utils/response.js";
import { UnauthorizedError } from "../../utils/errors.js";

// Helper pour extraire les métadonnées de la request
function extractMeta(req: Request) {
  return {
    userAgent: req.headers["user-agent"],
    ipAddress:
      (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ??
      req.socket.remoteAddress,
  };
}

export const AuthController = {
  /**
   * POST /auth/register
   */
  async register(req: Request, res: Response, next: NextFunction) {
    try {
      const dto = RegisterSchema.parse(req.body);
      const result = await AuthService.register(dto, extractMeta(req));
      sendSuccess(res, result, "Account created successfully", 201);
    } catch (err) {
      next(err);
    }
  },

  /**
   * POST /auth/login
   */
  async login(req: Request, res: Response, next: NextFunction) {
    try {
      const dto = LoginSchema.parse(req.body);
      const result = await AuthService.login(dto, extractMeta(req));
      sendSuccess(res, result, "Login successful");
    } catch (err) {
      next(err);
    }
  },

  /**
   * POST /auth/refresh
   */
  async refresh(req: Request, res: Response, next: NextFunction) {
    try {
      const dto = RefreshSchema.parse(req.body);
      const tokens = await AuthService.refresh(dto);
      sendSuccess(res, tokens, "Tokens refreshed");
    } catch (err) {
      next(err);
    }
  },

  /**
   * POST /auth/logout
   */
  async logout(req: Request, res: Response, next: NextFunction) {
    try {
      const dto = RefreshSchema.parse(req.body);
      await AuthService.logout(dto.refreshToken);
      sendSuccess(res, null, "Logged out successfully");
    } catch (err) {
      next(err);
    }
  },

  /**
   * POST /auth/verify-email
   */
  async verifyEmail(req: Request, res: Response, next: NextFunction) {
    try {
      const dto = VerifyEmailSchema.parse(req.body);
      await AuthService.verifyEmail(dto);
      sendSuccess(res, null, "Email verified successfully");
    } catch (err) {
      next(err);
    }
  },

  /**
   * POST /auth/forgot-password
   */
  async forgotPassword(req: Request, res: Response, next: NextFunction) {
    try {
      const dto = ForgotPasswordSchema.parse(req.body);
      await AuthService.forgotPassword(dto);
      // Toujours 200 même si email inconnu — sécurité anti-énumération
      sendSuccess(
        res,
        null,
        "If this email exists, a reset link has been sent",
      );
    } catch (err) {
      next(err);
    }
  },

  /**
   * POST /auth/reset-password
   */
  async resetPassword(req: Request, res: Response, next: NextFunction) {
    try {
      const dto = ResetPasswordSchema.parse(req.body);
      await AuthService.resetPassword(dto);
      sendSuccess(res, null, "Password reset successfully");
    } catch (err) {
      next(err);
    }
  },

  /**
   * GET /auth/me
   * Route protégée — nécessite le middleware `authenticate`
   */
  async changePassword(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw new UnauthorizedError();
      const dto = ChangePasswordSchema.parse(req.body);
      await AuthService.changePassword(req.user.sub, dto);
      sendSuccess(res, null, "Password changed successfully");
    } catch (err) {
      next(err);
    }
  },

  async getMe(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw new UnauthorizedError();
      const profile = await AuthService.getMe(req.user.sub);
      sendSuccess(res, profile);
    } catch (err) {
      next(err);
    }
  },
};
