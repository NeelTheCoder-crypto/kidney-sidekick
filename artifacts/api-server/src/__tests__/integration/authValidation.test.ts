import { describe, it, expect } from "vitest";
import request from "supertest";
import app from "../../app";
import { validateAccountDetails } from "../../../../mobile/lib/registrationValidation";
import { ApiError } from "../../../../mobile/lib/apiError";

const account = {
  username: "Signup validation",
  email: "signup-validation@example.invalid",
  password: "test-password-123",
  date_of_birth: "1970-01-15",
  gender: "male",
  height_cm: 175,
  weight_kg: 75,
  ckd_stage: 3,
};

describe("signup validation feedback", () => {
  it.each(["name@example.c", "name@example.com extra", "name..other@example.com"])(
    "rejects %s on both the form and API with useful feedback",
    async (email) => {
      expect(validateAccountDetails({ ...account, email, confirmPassword: account.password })).toMatch(/email address/);
      const res = await request(app).post("/api/auth/register").send({ ...account, email });
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/^Email:/);
      const error = new ApiError(res.body.error, res.status, res.body.details);
      expect(error.validationFields).toContain("email");
      expect(error.message).not.toBe("Invalid request");
    }
  );

  it("rejects overlong names before submission and identifies the field on the API", async () => {
    const username = "a".repeat(51);
    expect(validateAccountDetails({ ...account, username, confirmPassword: account.password })).toMatch(/50 characters/);
    const res = await request(app).post("/api/auth/register").send({ ...account, username });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/^Name:/);
    expect(new ApiError(res.body.error, res.status, res.body.details).validationFields).toContain("username");
  });

  it("identifies all rejected fields without echoing account values", async () => {
    const res = await request(app).post("/api/auth/register").send({ ...account, height_cm: null, weight_kg: 0 });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain("Height:");
    expect(res.body.error).toContain("Weight:");
    expect(new ApiError(res.body.error, res.status, res.body.details).validationFields).toEqual(["height_cm", "weight_kg"]);
    expect(res.body.error).not.toContain(account.email);
    expect(res.body.error).not.toContain(account.password);
  });

  it("preserves valid trimmed emails and password confirmation checks", () => {
    expect(validateAccountDetails({ ...account, email: "  name+tag@example.com  ", confirmPassword: account.password })).toBeNull();
    expect(validateAccountDetails({ ...account, confirmPassword: "different-password" })).toBe("Passwords do not match");
    expect(new ApiError("Account already exists", 409).validationFields).toEqual([]);
  });
});
