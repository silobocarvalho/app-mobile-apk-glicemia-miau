# Glicemia Miau 🐱

Aplicativo Android **offline-first** feito com **React Native + Expo**, **SQLite local** e sincronização em nuvem com **Firebase Firestore**, projetado para registrar rapidamente as medições de glicemia, medicações individuais e observações do gato **Miau** — sem risco de perder registros como no Google Sheets.

## Principais Recursos

- **Offline-first (zero perda de dados):** toda medição é gravada instantaneamente no banco SQLite do celular (mesmo sem internet ou em modo avião) e sincronizada automaticamente assim que a conexão volta.
- **Medicações em caixinhas individuais:** cada medicação (`Insulina`, `Dapa`, `Antifúngico`, etc.) é registrada em sua própria caixinha (`Nome` + `Dose`), salva como um único array JSON estruturado no SQLite e no Firestore.
- **Registro rápido em ~5 segundos:** data e hora já vêm preenchidas com *Agora* e as medicações da última medição são pré-carregadas para repetir em 1 toque (com atalhos de dose para insulina).
- **Observações gerais:** campo livre sempre visível + atalhos rápidos (`Trocado tiras medicação`, `Comeu bem`, `Mudança de dose`, `Jejum`).
- **Importar do Google Sheets (`.csv`):** lê o formato da planilha atual (incluindo datas como `7 / 12 / 26`, linhas vazias alternadas e células com quebra de linha), separa automaticamente cada medicação pelo `+`, ignora duplicatas e mostra uma prévia antes de confirmar.
- **Relatório PDF / CSV para o veterinário:** gera PDF limpo (pronto para enviar no WhatsApp) e CSV compatível com Excel/Google Sheets.

---

## 1. Como testar agora no celular (Expo Go)

Na pasta `glicemia-miau`:

```bash
npm install
npx expo start
```

> **Windows PowerShell:** se o PowerShell bloquear `npx.ps1`, use `npx.cmd expo start`.

1. Instale o aplicativo **Expo Go** no seu Android (Google Play).
2. Escaneie o QR Code exibido no terminal (celular e PC na mesma rede Wi-Fi).

> O app funciona **100% offline mesmo antes de configurar o Firebase**.

---

## 2. Como configurar a nuvem (Firebase Firestore — Plano Gratuito)

1. Acesse [Firebase Console](https://console.firebase.google.com/) e clique em **Adicionar projeto**.
2. No menu lateral, ative:
   - **Authentication** → **Método de login** → **E-mail/senha** → Ativar.
   - **Firestore Database** → **Criar banco de dados** → Modo produção (escolha a região mais próxima, ex.: `southamerica-east1`).
3. Na aba **Regras** do Firestore, cole as regras abaixo e clique em **Publicar**:

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{userId}/{document=**} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
  }
}
```

4. Em **Configurações do projeto** → **Seus aplicativos** → clique no ícone **Web (`</>`)** para registrar um app e copie os valores.
5. Duplique `.env.example` como `.env` e preencha:

```env
EXPO_PUBLIC_FIREBASE_API_KEY=...
EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN=...
EXPO_PUBLIC_FIREBASE_PROJECT_ID=...
EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET=...
EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=...
EXPO_PUBLIC_FIREBASE_APP_ID=...
```

6. Reinicie o app (`npx expo start -c`). Na aba **Ajustes**, crie sua conta com e-mail e senha — todos os registros locais pendentes serão enviados automaticamente para a nuvem!

---

## 3. Como gerar o `.apk` instalável no Android (sem Android Studio)

```bash
npx eas-cli login
npx eas-cli build -p android --profile preview
```

Ao final do build na nuvem, a Expo exibirá um link/QR Code para baixar e instalar o **`.apk`** diretamente no seu celular Android.

> Dica: se usar `.env` com o Firebase, configure as variáveis também no EAS Secrets / Environment Variables (`npx eas-cli env:create`) para que o `.apk` gerado já venha conectado ao seu projeto Firebase.

---

## 4. Comandos úteis e testes

```bash
# Verificação de tipos TypeScript
npx tsc --noEmit

# Testes unitários (importador CSV, medicações, SyncEngine, relatórios)
npm test

# Diagnóstico de compatibilidade Expo
npx expo-doctor
```
