/* ============================================================
   Ofoq Academy — Google Sign-In & Google Drive Sheet Sync Config
   ============================================================
   ملاحظة مهمة:
   الدخول بحساب جوجل والمزامنة مع شيت Google Drive غير مفعّلين بعد
   ما دام الحقلان أدناه فارغين. ووفق سياسة الأمان الصارمة (Fail-Closed)،
   تظل الشهادة مقفلة حتى يتم إعداد الاعتمادات وتأكيد النتيجة على الخادم.

   لتفعيل الدخول الإلزامي بحساب جوجل والمزامنة الموثّقة مع شيت Drive:
   1) googleClientId: معرّف OAuth 2.0 Web Client ID من Google Cloud Console
      (يجب وضع نفس المعرّف في EXPECTED_GOOGLE_CLIENT_ID داخل ofoq-google-sheet-sync.gs)
   2) syncWebhookUrl: رابط Web App الناتج عن نشر ofoq-google-sheet-sync.gs
   ============================================================ */

window.OFOQ_CONFIG = {
  googleClientId: "",
  syncWebhookUrl: "",
  requireSignInForCourses: true,
  requireGoogleAuth: true,
  requireServerCertVerification: true,
  allowLocalPreviewAuth: true,
  programName: "أكاديمية أفق | برنامج المهارات القيادية والتحليلية",
  certMinLessonPct: 100,
  certMinQuizPassCount: 6,
  certQuizPassScore: 75,
};
