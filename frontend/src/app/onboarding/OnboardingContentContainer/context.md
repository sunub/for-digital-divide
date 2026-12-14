# LoginContentContainer Context

## 1. Role and Purpose
- Renders the multi-step onboarding flow for login verification, using the `useFunnel` hook with step configurations defined in `funnelConfig.ts`.
- Manages animations using Framer Motion (`AnimationPresenceWrapper` wrapping `motion.div` from `motion/react`) when transitioning between steps.
- Injects steps into `useFunnel` only after the onboarding store has finished restoring from `sessionStorage` (`useOnboardingHasHydrated`); until then it passes `[]` and renders a loading placeholder.
- Resets onboarding state and redirects to `/dashboard` upon completing PIN registration.
- Displays a redirection reason dynamically using a `ToastMessage` component if the `reason` prop is present.

## 2. Core Sub-domains
- N/A

## 3. Shared Assets & Helpers
- N/A

## 4. Directory Structure (Max Depth 3)
```
LoginContentContainer/
├── LoginContentContainer.tsx
└── index.ts
```
