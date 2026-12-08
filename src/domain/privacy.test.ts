import { describe, expect, it } from "vitest";
import {
  HIDDEN_EMAIL_FALLBACK,
  containsEmail,
  redactEmailText,
  resolveAccountDisplay,
  stripEmails,
} from "./privacy";

describe("privacy helpers", () => {
  describe("containsEmail", () => {
    it("detects standard email addresses and ignores plain names or handles", () => {
      expect(containsEmail("haze74799@gmail.com")).toBe(true);
      expect(containsEmail("Work (user.name+tag@company.co.uk)")).toBe(true);
      expect(containsEmail("Haze")).toBe(false);
      expect(containsEmail("@anthropic")).toBe(false);
      expect(containsEmail(null)).toBe(false);
    });
  });

  describe("stripEmails", () => {
    it("removes emails and cleans surrounding separators and empty brackets", () => {
      expect(stripEmails("haze74799@gmail.com")).toBe("");
      expect(stripEmails("Work (work@gmail.com)")).toBe("Work");
      expect(stripEmails("Work · work@gmail.com")).toBe("Work");
      expect(stripEmails("work@gmail.com · Main")).toBe("Main");
      expect(stripEmails("Chrome: Work")).toBe("Chrome: Work");
    });
  });

  describe("resolveAccountDisplay", () => {
    it("preserves emails when hideEmails is false", () => {
      expect(
        resolveAccountDisplay(
          {
            label: "haze74799@gmail.com",
            profile_hint: "Haze",
            notes: "Pro plan · haze74799@gmail.com",
          },
          false,
        ),
      ).toEqual({
        primary: "haze74799@gmail.com",
        secondary: "Haze",
        notes: "Pro plan · haze74799@gmail.com",
        inlineLabel: "haze74799@gmail.com",
      });
    });

    it("promotes non-email profile_hint when primary label is an email", () => {
      expect(
        resolveAccountDisplay(
          {
            label: "haze74799@gmail.com",
            profile_hint: "Haze",
            notes: "Ultra",
          },
          true,
        ),
      ).toEqual({
        primary: "Haze",
        secondary: null,
        notes: "Ultra",
        inlineLabel: "Haze",
      });
    });

    it("hides secondary email hint when primary label is a non-email name", () => {
      expect(
        resolveAccountDisplay(
          {
            label: "Work",
            profile_hint: "work@company.com",
            notes: null,
          },
          true,
        ),
      ).toEqual({
        primary: "Work",
        secondary: null,
        notes: null,
        inlineLabel: "Work",
      });
    });

    it("falls back to Email hidden when only emails are stored", () => {
      expect(
        resolveAccountDisplay(
          {
            label: "haze74799@gmail.com",
            profile_hint: "backup@gmail.com",
            notes: "haze74799@gmail.com",
          },
          true,
        ),
      ).toEqual({
        primary: HIDDEN_EMAIL_FALLBACK,
        secondary: null,
        notes: null,
        inlineLabel: HIDDEN_EMAIL_FALLBACK,
      });
    });

    it("strips embedded emails from mixed label, hint, and notes", () => {
      expect(
        resolveAccountDisplay(
          {
            label: "Personal (alex@gmail.com)",
            profile_hint: "Chrome: Main · alex@gmail.com",
            notes: "Billing: alex@gmail.com",
          },
          true,
        ),
      ).toEqual({
        primary: "Personal",
        secondary: "Chrome: Main",
        notes: "Billing",
        inlineLabel: "Personal",
      });
    });
  });

  describe("redactEmailText", () => {
    it("redacts emails only when hideEmails is true", () => {
      expect(redactEmailText("haze74799@gmail.com", false)).toBe("haze74799@gmail.com");
      expect(redactEmailText("haze74799@gmail.com", true)).toBe(HIDDEN_EMAIL_FALLBACK);
      expect(redactEmailText("Claude · encarnacionether@gmail.com", true)).toBe("Claude");
      expect(redactEmailText("Main", true)).toBe("Main");
    });
  });
});
