# وضعیت پروژه برای گفتگوی بعدی (۱۴۰۵/۰۹/۰۹)

ترتیب خواندن: `CLAUDE.md` ← `docs/DECISIONS.md` (بندهای ۱ تا ۳۷؛ آنچه آنجا تصمیم شده دوباره پرسیده نشود) ← همین فایل ←
`docs/SHOP-PLAN.md` (نقشهٔ فروشگاه) ← `docs/SITE-CONTRACT.md` (قرارداد اپ و سایت).

## کجا هستیم
- **همه‌چیز منتشر است** (روی `main`، نسخهٔ اپ **۳۶**). شاخهٔ کار: `claude/synzhin-pricing-system-wx0y26` (با `main` یکی).
- **اپ** (برای سروین و فربد): ویترین و قیمت‌گذاری با فرمول، فاکتور، مشتری و سفارش سفارشی، مالی، تحلیل، تنظیمات در سه بخش
  (قیمت‌گذاری / سایت و فروشگاه / فاکتور و حساب)، همگام‌سازی دو گوشی، صندوق درخواست‌ها و **سفارش‌های سایت** (بررسی فیش، «پرداخت تأیید شد» → فاکتور، آماده‌سازی، ارسال با کد رهگیری، تحویل)، **خبر روی گوشی** (Web Push).
- **سایت**: ویترین، صفحهٔ واقعی هر اثر (`site/p/<id>.html`)، مجموعه‌ها، «جفت خودت را بساز»، تک/جفت و سایز با زمان آماده‌سازی، سفارش اختصاصی،
  حساب مشتری (شماره + رمز)، **سبد، نشانی، پرداخت کارت‌به‌کارت با کپی، فرستادن فیش، پیگیری سفارش**، **کاتالوگ زنده** (قیمت و موجودی در هر بازدید از سرور).
- **فروش در سایت هنوز بسته است:** سروین باید در اپ ← تنظیمات ← «پرداخت کارت‌به‌کارت» کارت، شبا، نام صاحب حساب و دو هزینهٔ ارسال را وارد و کلید را روشن کند.
  تا آن وقت سایت مثل قبل با پیام واتس‌اپ کار می‌کند و آیکن سبد دیده نمی‌شود.
- آدرس‌ها: اپ https://farbodforoudii-cpu.github.io/Seenzhin/ ، سایت https://farbodforoudii-cpu.github.io/Seenzhin/site/ (S بزرگ).

## سرورها
- **Supabase سین ژین:** پروژهٔ `kqldulgljqrpwrndiwgc` (eu-central-1). کلید عمومی در `js/config.js` و `site/data/site.json`.
  فضای حساب سروین: `space_id = 9d311a45-25c3-4c2d-8774-5e21deeba75c`. پروژهٔ مشترک قدیمی `paclucymaqgellnlctbv` فقط بایگانی است؛ دست نزنید.
- همهٔ جدول‌ها بسته‌اند (RLS بدون policy)؛ دسترسی فقط از راه تابع‌ها. فایل‌های SQL (همه اعمال شده):
  `supabase/new-project.sql` (eco_items، eco_pull/push)، `site-catalog.sql` (`seenzhin_site_catalog`)، `site-request.sql`، `site-signal.sql`،
  `shop-accounts.sql` (حساب مشتری)، `shop-orders.sql` (`shop_terms`، `shop_order`، `shop_orders`، `shop_receipt`)، `push.sql` (خبر).
- **Edge Function** `seenzhin-push` (کد در `supabase/functions/seenzhin-push/index.ts`، verify_jwt خاموش چون فقط صف خود پایگاه داده را می‌فرستد؛ کلید امضا را خودش ساخته و در `push_keys` نگه می‌دارد).
- **مدل داده:** سفارش سایت = رکورد `request` با `type: 'order'` (سرور یک بار می‌نویسد، بعد فقط اپ مرحله را عوض می‌کند)؛ فیش = رکورد جدای `receipt` (فقط سرور).
  کارت و شبا در `settings.shop` روی گوشی و ردیف خود حساب؛ هرگز در مخزن.
- **GitHub Actions:** `tests.yml` (آزمون‌ها روی هر push) و `site-catalog.yml` (ساخت کاتالوگ و عکس‌های سایت؛ «هر ۱۵ دقیقه» ولی GitHub آن را کند اجرا می‌کند؛
  اثرِ تازه بعد از همین اجرا عکس می‌گیرد؛ دستی: Actions ← site-catalog ← Run).

## نقشهٔ کد (بدون build، ES modules)
- اپ: `js/app.js` (همهٔ صفحه‌ها)، `js/model.js` (قیمت، موجودی `unitsOf`)، `js/analysis.js`، `js/invoice.js`، `js/orders.js` (سفارش سفارشی)، `js/money.js`،
  `js/requests.js` (درخواست‌ها و سفارش‌های سایت، `orderStatus`)، `js/shopopts.js` (مجموعه، تک/جفت، سایز، کارت و شبا)، `js/site.js` + `js/sitebuild.js` (قاعدهٔ کاتالوگ سایت، مشترک با سایت)،
  `js/sync.js` (همگام‌سازی؛ `KINDS_V` ۶)، `js/push.js` (خبر)، `js/db.js` (IndexedDB نسخهٔ ۸)، `sw.js` (`VERSION` هر انتشار بالا برود).
- سایت: `site/js/main.js` (مسیرها و صفحه‌ها)، `site/js/catalog.js` (منطق خالص)، `site/js/cart.js` (سبد و پرداخت)، `site/js/account.js`، `site/js/live.js` (کاتالوگ زنده)، `site/js/send.js`،
  `site/tools/sync-catalog.mjs` + `import-catalog.mjs` (ساخت کاتالوگ، عکس سبک، صفحهٔ هر اثر، sitemap). پس از تغییر `site/index.html` صفحه‌های `site/p/` دوباره ساخته شوند.

## آزمون پیش از هر عکس یا انتشار
```
python3 -m http.server 8771            # در ریشهٔ مخزن؛ با Bash run_in_background و timeout 7200000 (بعد از ۲ ساعت می‌میرد)
for f in tests/*.test.mjs; do node $f; done
NODE_PATH=$(npm root -g) node tests/e2e/<name>.cjs
```
- بازبینی کامل با عکس و بررسی خودکار (سرریز، متن بریده، فونت ریز، رقم لاتین، «·»، محاوره): `tests/e2e/audit.cjs` (اپ) و `tests/e2e/site-audit.cjs` (سایت).
- فروشگاه: `site-cart.cjs`، `site-orders.cjs`، `push.cjs`، `site-live.cjs`، `site-account.cjs`، `shop-admin.cjs`. بقیه: `requests`، `sync`، `orders`، `options`، `site-options`، `site-pages`، `site-core`، `money`، `demand`، `soldprice`، `site`، `home`، `product`.
- تابع‌های سرور را داخل `DO` با `raise exception` آخر (برگشت کامل) آزمایش کنید. این محیط به supabase.co و github.io مستقیم راه ندارد؛ برای صدا زدن Edge Function از `net.http_get/post` در SQL و خواندن `net._http_response` استفاده کنید.
- داده‌های آزمون ساختگی است؛ شمارهٔ کارت آزمون `4111111111111111`. عدد واقعی، نام مشتری یا کارت واقعی هرگز وارد مخزن نشود.

## روش کار با فربد (تجربه‌شده)
- فارسی، کوتاه، سؤال‌ها یکی‌یکی با گزینه. پیش از انتشار هر چیز دیداری: عکس + توضیح کوتاه، بعد «منتشر کن».
- **انتشار** = fast-forward کردن `main` به شاخهٔ کار و push، فقط بعد از «منتشر کن». سامانهٔ ایمنی گاهی push به `main` را در فرمان ترکیبی رد می‌کند: جدا و ساده اجرا شود.
- **تغییر SQL:** `apply_migration` معمولاً منتظر تأیید می‌ماند و به فربد نمی‌رسد (time out). راه مطمئن: فایل SQL برای فربد فرستاده شود تا در SQL Editor
  (https://supabase.com/dashboard/project/kqldulgljqrpwrndiwgc/sql/new) اجرا کند؛ هشدار «destructive» را باید تأیید کند. بعد با `execute_sql` بررسی شود.
- فربد به گوشی سروین دسترسی ندارد؛ گوشی سروین با باز شدن آنلاین خودش به نسخهٔ تازه می‌رسد.

## کارهای باز
1. **بازنگری برند (بند ۳۷)** روی شاخهٔ `claude/seenzhin-pricing-system-a2g8uj` ساخته شد (نسخهٔ اپ ۳۷). برای کامل شدن:
   فربد `supabase/brand-37.sql` را در SQL Editor اجرا کند؛ عکس‌ها و متن‌ها طبق `docs/BRAND-PHOTOS.md`.
   آزمون مرورگر بدون سرور محلی: اجرای `python3 -m http.server` در این محیط اجازه نگرفت؛ به‌جایش `node -r ./tests/e2e/serve-hook.cjs tests/e2e/<name>.cjs`
   (فایل‌ها را بی‌سرور از دیسک به Playwright می‌دهد). عکس‌های پیش‌نمایش با عکس‌های برند: `BRAND=1` روی `site-audit.cjs`.
2. سروین: اطلاعات پرداخت و دو هزینهٔ ارسال در اپ، روشن کردن کلید، یک خرید آزمایشی واقعی با مبلغ کم.
3. خبر روی گوشی: روی گوشی فربد و سروین روشن و «آزمایش» شود (آیفون: اپ از صفحهٔ اصلی، iOS ۱۶٫۴+؛ رسیدن خبر در ایران هنوز آزموده نشده).
4. **ریسک اصلی:** دسترسی مشتری داخل ایران بدون VPN به github.io و supabase.co آزموده نشده. اگر بسته باشد: میزبان و دامنهٔ ایرانی (بعد اینماد و درگاه آنلاین).
5. محتوا از سروین: مجموعهٔ آشنا در اپ (قیمت تک، سایزها)، عکس‌های فضاسازی، داستان برند، متن نگهداری.
6. بعداً: بازیابی رمز با ایمیل (سرویس ایمیل و دامنه)، بررسی فیش با AI (احتمالاً پولی)، دو حساب خالی روی سرور قدیم (بایگانی فقط با تأیید فربد).
