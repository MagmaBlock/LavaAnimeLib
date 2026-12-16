import { Router } from "express";
import { userRegister } from "../../controllers/v2/user/register.js";
import { userLogin } from "../../controllers/v2/user/login.js";
import { userLogout } from "../../controllers/v2/user/logout.js";
import { changePassword } from "../../controllers/v2/user/change-password.js";
import { getUserInviteCode } from "../../controllers/v2/user/invite-code/get.js";
import { createUserInviteCode } from "../../controllers/v2/user/invite-code/new.js";
import { revokeUserInviteCodeController } from "../../controllers/v2/user/invite-code/revoke.js";
import { previewUserInviteCode } from "../../controllers/v2/user/invite-code/preview.js";
import { getUserInfo } from "../../controllers/v2/user/info/get.js";
import { updateAvatar } from "../../controllers/v2/user/info/update-avatar.js";
import { updateName } from "../../controllers/v2/user/info/update-name.js";
import { updatePermission } from "../../controllers/v2/user/info/update-permission.js";
import { requireLogin, requireAdmin } from "../../middleware/auth/require-auth.js";
import { userList } from "../../controllers/v2/user/list.js";
import { adminChangePassword } from "../../controllers/v2/user/admin-change-password.js";
import { sendEmailCode } from "../../controllers/v2/user/email/send-code.js";
import { emailLogin } from "../../controllers/v2/user/email/login.js";
import { sendVerifyEmailCodeController } from "../../controllers/v2/user/email/verify-send.js";
import { confirmVerifyEmail } from "../../controllers/v2/user/email/verify-confirm.js";
import { requestEmailChangeController } from "../../controllers/v2/user/email/change-request.js";
import { verifyOldEmailController } from "../../controllers/v2/user/email/change-verify-old.js";
import { resendNewEmailCodeController } from "../../controllers/v2/user/email/change-resend.js";
import { confirmEmailChangeController } from "../../controllers/v2/user/email/change-confirm.js";
import { sendPasswordResetCode } from "../../controllers/v2/user/password-reset/send.js";
import { confirmPasswordReset } from "../../controllers/v2/user/password-reset/confirm.js";

const router = Router();

router.post("/register", userRegister);
router.post("/login", userLogin);
router.post("/logout", userLogout);
router.post("/changepassword", requireLogin, changePassword);

// 邮箱验证码登录与找回密码（公开）
router.post("/email-code/send", sendEmailCode);
router.post("/email-login", emailLogin);
router.post("/password-reset/send", sendPasswordResetCode);
router.post("/password-reset/confirm", confirmPasswordReset);

// 邮箱验证与换绑（需登录）
router.post("/email/verify/send", requireLogin, sendVerifyEmailCodeController);
router.post("/email/verify/confirm", requireLogin, confirmVerifyEmail);
router.post("/email/change/request", requireLogin, requestEmailChangeController);
router.post("/email/change/verify-old", requireLogin, verifyOldEmailController);
router.post("/email/change/resend", requireLogin, resendNewEmailCodeController);
router.post("/email/change/confirm", requireLogin, confirmEmailChangeController);
router.get("/invite/preview", previewUserInviteCode);
router.get("/invite/get", requireLogin, getUserInviteCode);
router.post("/invite/new", requireLogin, createUserInviteCode);
router.post("/invite/revoke", requireLogin, revokeUserInviteCodeController);
router.get("/info", getUserInfo);
router.post("/info/avatar", requireLogin, updateAvatar);
router.post("/info/name", requireLogin, updateName);
router.post("/info/permission", requireLogin, requireAdmin, updatePermission);

router.get("/list", requireLogin, requireAdmin, userList);
router.post("/admin-change-password", requireLogin, requireAdmin, adminChangePassword);

export default router;
