# Prompts used

AI tooling: Claude (chat). The work was done step by step, with an
architecture question asked and answered before each design decision.

1. Initial prompt: the full assignment text, plus "ask me questions whenever
   there is an architectural design of the system".
2. Answers to the architecture questions (API shape, HTTP stack, numeric
   precision, wire format, division precision, optional operations,
   percentage semantics, layering, frontend model, deployment).
3. Domain edge cases: precision 16/100, rounding half away from zero,
   integer exponents with a cap of 1000.
4. Input policy: no scientific notation, 256-character limit.
5. Service layer: one method per operation, typed errors, Pow size guard.

## Codex requests

The earlier Claude entries above are the original project notes. The complete Claude conversation and the original backend attachment were unavailable. The following user prompts are transcribed from the available Codex conversation, with formatting normalized. Local paths and IDE metadata are omitted. The final audit entry excludes the separately supplied assignment brief.

### HTTP and server

```text
Bu projede eklediğim dosyadaki backend middleware ve server aşamasını sen uygula.
Önce mevcut kodu, Git branch'ini ve git status çıktısını incele. Dosyadaki kodları mevcut mimariye uyarlayarak uygula.

Yapılacaklar:
1. feat/server branch'ini oluştur.
2. api.go içine middleware'leri bağla.
3. Request ID, JSON request logging, panic recovery ve security headers ekle.
4. errors.go ve handlers.go dosyalarını request ID desteği için güncelle.
5. Middleware unit testlerini yaz.
6. cmd/server altında config, main ve graceful shutdown implementasyonunu oluştur.
7. Server testlerini yaz.
8. gofmt, go vet ve go test -race -cover çalıştır.
9. Hataları düzelt ve testler geçene kadar devam et.
10. Server'ı çalıştırıp health, addition ve division-by-zero endpoint'lerini doğrula.

Mevcut domain ve service davranışlarını koru.
Frontend'e henüz başlama.
Mevcut kullanıcı değişikliklerini silme.
Force push kullanma.

Her adım için benden onay beklemeden uygulamayı tamamla.
Sonunda değişiklikleri, test sonuçlarını ve öğrendiğimden emin olmam gereken mimari noktaları Türkçe özetle.
```

### Parser

```text
Eklediğim dosyadaki frontend parser aşamasını bu projede sen uygula.
Önce mevcut repo, branch ve Git durumunu incele. Server aşaması main'e merge edilmişse feat/frontend branch'inde çalış. Mevcut değişiklikleri koru.

Yapılacaklar:
1. Vitest ayarlarını, test-setup.ts dosyasını ve TypeScript config güncellemesini yap.
2. src/engine/types.ts ve parser.test.ts dosyalarını oluştur.
3. parser.ts dosyasını uygula.
4. İşlem önceliğini, üs işleminin sağdan birleşmesini, parantezleri ve √( token'ını destekle.
5. withClosedGroups ile eksik kapanış parantezlerini tamamla.
6. Hataları ParseResult üzerinden döndür.
7. Dosyadaki düzeltilmiş withClosedGroups testlerini kullan. İlk hatalı test bloğunu ekleme.
8. npm test ve TypeScript typecheck çalıştır. Hataları düzelt.
9. Testler geçerse değişiklikleri feat/frontend branch'inde commit et.

Şimdilik evaluator, API client, reducer ve UI geliştirme. Bu aşamada yalnızca parser ve ilgili testleri tamamla.
Git push veya merge yapma.
Sonunda değişiklikleri, test sonuçlarını ve mülakatta açıklayabileceğim mimari kararları Türkçe özetle.
```

### Evaluator

```text
Context: React + TypeScript calculator frontend in ~/calculator/frontend (branch feat/frontend).
Existing: src/engine/{types.ts,parser.ts,parser.test.ts}. I added three test files
(src/engine/testing.ts, parser.spans.test.ts, evaluator.test.ts). They are the spec:
make them pass. Do NOT edit those three files.

Do this, in order:

1. src/engine/types.ts: add export interface Span { readonly start: number; readonly end: number }
and a span: Span field on every Node variant (number, binary, sqrt).
Spans are token indices into the array given to parse(); end is exclusive.
- number: [i, i+1)
- binary: [left.span.start, right.span.end)
- sqrt: from the index of the "√(" token to the index of its closing ")" + 1
- parenthesized group "( expr )": return the inner node with its span REPLACED by
  [index of "(", index of ")" + 1), i.e. widened to include the parentheses.

Update src/engine/parser.ts accordingly. Keep all existing behavior and keep parse()
returning ParseResult without throwing for bad input.

2. Create src/engine/calculator.ts exporting:
- class CalculatorError extends Error { readonly code: string; constructor(code: string, message: string) }
  (set this.name = 'CalculatorError')
- interface Calculator with these methods (all return Promise<string>, signal optional):
  add(a, b, signal?), subtract(a, b, signal?), multiply(a, b, signal?), percentage(a, b, signal?),
  divide(a, b, precision: number | undefined, signal?),
  power(base, exponent, precision: number | undefined, signal?),
  sqrt(a, precision: number | undefined, signal?)

3. Create src/engine/evaluator.ts exporting
evaluate(node: Node, calc: Calculator, options?: { precision?: number; signal?: AbortSignal }): Promise<EvalResult>
and the types:
EvalResult = { ok: true; value: string } | { ok: false; error: EvalError }
EvalError = { kind: 'aborted' } | { kind: 'calculation'; code: string; message: string; span: Span }
Rules:
- Post-order, left operand before right, strictly one calc call at a time (await each; no Promise.all).
- Operator mapping: + add, - subtract, * multiply, % percentage, / divide, ^ power; sqrt node -> calc.sqrt.
  Only divide, power and sqrt receive options.precision (undefined when unset; 0 must be passed through).
- A number node returns its text with no calc call.
- Pass options.signal to every calc call.
- Check signal.aborted at the very start, before every calc call, and after every calc call returns;
  if aborted, return { ok: false, error: { kind: 'aborted' } }.
- If calc rejects with a DOMException named 'AbortError', return the aborted result.
- If calc rejects with CalculatorError, return { ok: false, error: { kind: 'calculation', code, message, span: <span of the node whose call failed> } }
  and stop evaluating (do not make further calls).
- Any other error is a bug: rethrow it.
- Use a discriminated union, no any, no non-null assertions, no new dependencies.

4. Minor: refactor src/engine/parser.test.ts to import lex from './testing' instead of
defining its own copy (only if all its tests still pass unchanged otherwise), and add
'src/engine/testing.ts' to coverage.exclude in vitest.config.ts.

5. Verify and report the raw output of:
cd ~/calculator/frontend && npm test && npx tsc -p tsconfig.app.json --noEmit && npx tsc -p tsconfig.node.json --noEmit
and npm run coverage (just the table). Then commit:
git add frontend && git commit -m "feat(engine): add node spans and sequential cancellable evaluator"
Do not push, merge, reset, or touch backend files. If a test seems wrong, tell me instead of editing it.
```

### API client

```text
Bu ZIP içindeki CODEX_TASK.md dosyasını oku ve uygula.
Mevcut calculator projemle entegre et.
Testleri çalıştır ve başarılıysa commit al.
Push veya merge yapma.
```

### Reducer

```text
REDUCER_TASK.md dosyasını oku ve reducer'ı uygula.
Testleri değiştirmeden geçir.
Mevcut projeyle TypeScript uyumluluğunu doğrula.
Tüm testler geçerse commit al.
Push veya merge yapma.
```

### React interface

```text
ZIP içindeki UI_TASK.md dosyasını oku ve uygula.
Mevcut calculator projesine hook ve UI dosyalarını entegre et.
Testleri, TypeScript kontrollerini ve build'i çalıştır.
Go backend ile canlı proxy doğrulaması yap.
Başarılıysa feat/frontend branch'inde commit al.
Push veya merge yapma.
```

### Visual adjustments

```text
Hesap makinesinin görsel tasarımında küçük düzenlemeler yap.
1. Başlıktaki "DECIMAL CALCULATOR" yazısını kaldır. "Calculator" başlığı kalsın.
2. Sağ üstteki dekoratif yeşil noktayı kaldır.
3. Sayfa arka planındaki gradient'i kaldır. Düz, hafif sıcak gri (#e5e3df) kullan.
4. Kullanılmayan CSS sınıflarını temizle.

Şunları koru:
- Koyu hesap makinesi gövdesi
- Yeşil LCD ekran
- Tuş renkleri ve yerleşimi
- Turuncu eşittir tuşu
- Mobil uyumluluk ve klavye desteği
- Mevcut hesaplama davranışları

Yalnızca bu görsel düzenlemeleri uygula.
Testleri ve build'i çalıştır.
Başarılıysa değişiklikleri commit et.
Push veya merge yapma.
```

### Delivery audit

```text
Bu projeyi teslim öncesi kapsamlı şekilde denetle. Gereksinimleri karşılıyorsa eksikleri tamamla ve GitHub’a push et.

1. Git durumunu, branch’leri ve mevcut kodu incele. Kullanıcı değişikliklerini koru.
2. Gereksinimleri doğrula:
- React + TypeScript frontend
- Go REST API
- Toplama, çıkarma, çarpma, bölme
- Üs, karekök, yüzde
- Input validation ve hata yönetimi
- Responsive arayüz
- Frontend ve backend unit testleri
3. Backend'de go vet ./... ve go test ./... -race -cover çalıştır.
4. Frontend'de npm test, TypeScript kontrolleri, npm run coverage ve npm run build çalıştır.
5. Gerçek Go backend ile frontend'i çalıştır. Başarılı hesaplama, sıfıra bölme ve API bağlantısını canlı doğrula. Mevcut çalışan süreçleri kapatma.
6. README.md dosyasını kontrol et ve eksiklerini tamamla:
- Projenin amacı ve mimarisi
- Gerekli Go ve Node sürümleri
- Kurulum adımları
- Frontend ve backend çalıştırma komutları
- API endpoint ve curl örnekleri
- Test ve coverage komutları
- Tasarım kararları ve varsayımlar
7. docs/PROMPTS.md dosyasını kontrol et. Erişebildiğin gerçek AI promptlarını kaydet. Eksik promptları uydurma, eksikleri raporla.
8. Güncel frontend ve backend coverage raporlarını kaydet.
9. Secret, .env, node_modules ve gereksiz build dosyalarının Git'e eklenmediğini kontrol et.
10. Gerçek hataları düzelt. Docker opsiyonel, sırf bunun için teslimi geciktirme.

Tüm kontroller başarılıysa:
- İlgili değişiklikleri commit et.
- Güvenliyse feat/frontend branch'ini main'e merge et.
- GitHub'a normal push yap.
- Force push, reset --hard ve git clean kullanma.

Sonunda şunları paylaş:
- Gereksinimlerin karşılanma durumu
- Test ve coverage sonuçları
- Canlı entegrasyon sonucu
- Eksik kalan herhangi bir şey
- Son commit hash'i
- Push sonucu ve teslim edilecek GitHub repo linki
```

## Supplied ZIP task instructions
### API client integration

Integrate the three files under frontend/src/api into the existing calculator repository on feat/frontend.

1. Inspect git status and the existing src/engine/calculator.ts and vite.config.ts first. Preserve all user changes. The contract used to test this package was inferred from the provided specification, so check it against the real interface.
2. Copy messages.ts and httpCalculator.ts into frontend/src/api. The included httpCalculator.test.ts is the supplied test specification. If an existing test differs, preserve it and report the difference before changing it.
3. Install the compatible test dependency with npm install -D msw@2 from frontend. The supplied tests use the MSW 2 onUnhandledRequest option.
4. Add the Vite development proxy for /api to http://localhost:8080 with changeOrigin enabled and a rewrite that removes the leading /api. Preserve existing Vite settings.
5. Run npm test, npx tsc -p tsconfig.app.json --noEmit, npx tsc -p tsconfig.node.json --noEmit, and npm run coverage. Fix integration issues in the implementation or configuration. Report any suspected incorrect test instead of silently changing it.
6. Do not push, merge, reset or modify backend files. If all checks pass, commit the frontend API client changes on feat/frontend.

Report the checks and any adaptations in Turkish.

The standalone package passed 43 supplied tests and a strict TypeScript check with MSW 2.15.0. The local project and its actual Calculator interface were not available during this check.

### Calculator reducer

Implement frontend/src/state/calculatorReducer.ts in the existing calculator repository on feat/frontend. The accompanying test file defines the requested behavior.

1. Inspect git status and the existing engine/types.ts, parser.ts and evaluator.ts. Preserve existing changes. Import their exported types and functions.
2. Copy frontend/src/state/calculatorReducer.test.ts into the project. If a test conflicts with the existing public engine contract, report it rather than silently changing the test.
3. Implement the pure reducer and export the types, initialState and calculatorReducer described below. Use the existing parse(withClosedGroups(tokens)) for equals. Do not call fetch or evaluate inside the reducer.
4. Run npm test, the app and node TypeScript checks, and npm run coverage. Fix implementation issues. If all checks pass, commit the new reducer and tests on feat/frontend.
5. Do not push, merge, reset, or modify backend files. Leave React components, hooks and CSS for the next stage.

#### Public contract

Import Node, Operator and Token from ../engine/types, ParseErrorCode from ../engine/parser, and EvalError and EvalResult from ../engine/evaluator.

```ts
export type Digit = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9';
export type CalculatorAction =
  | { type: 'digit'; digit: Digit }
  | { type: 'operator'; op: Operator }
  | { type: 'decimal' | 'open' | 'close' | 'sqrt' | 'negate' | 'backspace' |
      'clear' | 'equals' | 'ans' | 'fix' }
  | { type: 'evaluationFinished'; id: number; result: EvalResult };

export type ReducerError =
  | { kind: 'parse'; code: ParseErrorCode; index: number }
  | Extract<EvalError, { kind: 'calculation' }>;

export interface CalculatorState {
  phase: 'editing' | 'evaluating' | 'result' | 'error';
  tokens: readonly Token[];
  entry: string;
  ans: string | null;
  precision: number | undefined;
  pending: { id: number; node: Node; precision: number | undefined } | null;
  error: ReducerError | null;
  nextId: number;
}

export const initialState: CalculatorState = /* initial values in the test */;
export function calculatorReducer(state: CalculatorState, action: CalculatorAction): CalculatorState;
```

#### Behavior

- When two operators are pressed consecutively, replace the previous operator. After a result, an operator continues from that result. A digit after a result starts a fresh expression. Repeated equals leaves the result unchanged.
- Keep the current number as an entry string and committed expression parts as tokens. Support decimals, sign toggling, parentheses, square-root groups, binary percentage, powers, and backspace. Remove a trailing decimal point when committing a number. Avoid implicit multiplication and duplicate decimal points.
- Equals auto-closes open groups with the existing helper. A parse error sets phase to error with its code and index. A valid expression becomes pending with a fresh numeric ID and a snapshot of precision. Return the same state for equals on an empty expression.
- evaluationFinished only applies to the currently pending ID. A success stores the value as the result and Ans. A calculation error is preserved for display. An aborted evaluation returns to editing. Stale responses are ignored.
- Clear (AC) cancels the pending state and clears the expression and error, preserving Ans, FIX and the ID counter. A future React effect will abort the old request when pending is cleared.
- While evaluating, ignore editing keys except clear and fix. FIX cycles Auto, 2, 4, 8, 16, Auto. Auto is undefined. Ans inserts the last successful value when an operand is expected.
- The next digit after an error starts fresh. The negative key toggles the current numeric entry or starts a negative entry. Do not mutate prior state.

These UI behavior details are proposed defaults for this stage. Keep the reducer pure and report any needed contract changes.

#### Validation

The 23 tests were checked against a reference reducer in an isolated harness using the earlier supplied parser and a stub evaluator type contract. The real repository was not available for validation. Verify against its current types and test configuration.

### React calculator interface

Integrate the supplied React hook, keyboard support, calculator UI, styles and tests into the existing repository on feat/frontend.

1. Inspect git status, the existing reducer, evaluator, Calculator interface, HTTP adapter and React entrypoint. Preserve existing user changes. The supplied implementation was checked against an isolated copy of the previously reported contracts, so adapt imports and types to the actual repository where necessary.
2. Copy the supplied files under frontend/src/hooks and frontend/src/components into the corresponding project folders. Connect CalculatorPage to the existing App. Preserve any existing application behavior. Remove conflicting Vite starter styles only if they are still starter styles. Ensure body has zero margin and the root can use the full viewport width.
3. Keep all network calls in useCalculator's effect. Abort on cleanup, guard against stale results, and preserve the pending precision snapshot. Keep the reducer pure. Do not modify backend files.
4. Keep keyboard support for digits, arithmetic operators, parentheses, decimal point or comma, Enter or =, Backspace and Escape. Ignore shortcuts and editable fields. A tab-focused button retains native Enter activation. Keep the full result string in the scrollable LCD.
5. Install @testing-library/user-event as a dev dependency if missing. The tests also use the project's existing React Testing Library, jest-dom, jsdom and Vitest setup. If a test conflicts with the actual public contracts, report the difference rather than silently changing its behavior.
6. Run npm test, the app and node TypeScript checks, npm run coverage and npm run build from frontend. Fix integration issues.
7. When practical, start the Go server and Vite dev server and verify the /api/healthz and /api/v1/add proxy paths. Stop only processes you started. Report clearly if the live check cannot be run.
8. Commit the frontend changes on feat/frontend after checks pass. Do not push, merge or reset.

Report test results and any adaptations in Turkish.

#### Verification

The 11 supplied UI tests passed in an isolated React and jsdom harness. Strict TypeScript, a Vite build and 66 existing API and reducer tests also passed in that harness. The actual repository and live Go backend were not available for this verification.

#### Design choices

The interface uses a dark calculator body and a light, horizontally scrollable LCD. The hook cancels work on clear or unmount and suppresses stale completions. Keypad clicks avoid moving mouse focus so Enter can continue to work as equals. Keyboard users can still focus and activate buttons with Tab and Enter.

## Docker support (Codex)

```text
Projeye Docker desteği ekle.

1. Mevcut frontend ve backend yapılandırmasını incele.
2. Go backend için multi-stage Dockerfile oluştur.
3. React frontend için multi-stage Dockerfile oluştur.
4. Production frontend'i Nginx ile sun.
5. Nginx /api isteklerini Go backend'e yönlendirsin. Mevcut API sözleşmesini koru.
6. Repository kökünde compose.yaml oluştur.
7. Gerekli .dockerignore dosyalarını ekle.
8. README'ye Docker ile çalıştırma ve durdurma komutlarını ekle.

Beklenen kullanım:
docker compose up --build
Frontend: http://localhost:3000

Docker mevcutsa build ve canlı entegrasyonu doğrula.
Toplama ve sıfıra bölme senaryolarını test et.
Mevcut çalışan süreçleri ve container'ları kapatma.

Mevcut testleri ve build'i tekrar çalıştır.
Gereksiz mimari değişiklik yapma.
Başarılıysa değişiklikleri commit et.
Güvenliyse main'e al ve normal push yap. Force push kullanma.

Docker doğrulanamazsa bunu açıkça raporla.
```
