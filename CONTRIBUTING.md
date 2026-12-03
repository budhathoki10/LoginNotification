# Contributing

Use Node 22 or newer and npm ci. Run npm run check and npm run test:package before submitting changes. Tests must mock outbound delivery and never need credentials. Include regression tests for security or reliability changes. Keep runtime dependencies at zero unless there is a documented reason. Never include secrets in issues or fixtures.
