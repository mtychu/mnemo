# UI and Native Android Strategy

## Status

Accepted for current planning on 2026-12-24.

## Context

Mnemo is currently a React/Vite browser application. It must become easier to maintain now, while preserving the longer-term goal of a native Android application.

A browser component library cannot be reused directly by a native Android application. React Native and a web wrapper would preserve more implementation, but they would conflict with the desired native Android direction.

## Decision

Use **MUI with Material 3 design principles** for the web application.

The eventual Android application will be implemented separately in Kotlin with **Jetpack Compose and Material 3**. The two applications will share product behavior, design tokens, terminology, and API contracts, but not UI source code.

## Alternatives Considered

### Radix UI / Headless Primitives

Radix was initially selected because it provides excellent accessible behavior with no visual opinion: dialogs, focus management, popovers, keyboard navigation, and selection primitives. That is a strong choice for a web application that must remain visually custom.

It was rejected after the user clarified that the long-term target is a native Android application, not a wrapped web application. Radix improves web accessibility and maintenance, but its primitive vocabulary does not map as directly to Material 3 and Jetpack Compose as MUI's component vocabulary does.

### PWA / TWA / Capacitor

A PWA or wrapped Android app would reuse much of the React implementation and is technically lower-effort. It was explicitly not selected as the long-term architecture because the desired end state is a native Android application with platform-native behavior.

A PWA may still be useful later as an interim distribution or evaluation step, but it is not an architectural reason to choose browser-native UI components.

### MUI

MUI was selected for the browser implementation because it provides both mature accessible behavior and a Material 3-aligned component vocabulary that can be translated deliberately into Compose.

## Why MUI

- Its Material component vocabulary maps naturally to Jetpack Compose Material 3.
- It provides mature responsive behavior, dialogs, menus, fields, buttons, checkboxes, snackbars, tables, and navigation patterns.
- It has a complete theming system suitable for recording and translating design tokens.
- It enables the web app to exercise Android-like interaction patterns before the native implementation exists.

## Explicit Non-Goals

- Do not wrap the web application in Capacitor, TWA, or another browser shell as the long-term Android architecture.
- Do not optimize the web component API for direct code reuse in Compose.
- Do not replace native platform conventions with web-specific navigation or interaction patterns merely because they are convenient.

## Portability Strategy

Optimize portability at these boundaries:

- Keep dictionary extraction and tokenization in UI-independent modules.
- Keep review queue, known vocabulary, and sense-card behavior in domain/storage modules.
- Define stable TypeScript contracts for enrichment and Anki APIs; document equivalent Kotlin models when Android work starts.
- Use semantic actions and Material terminology consistently: review, queue, known vocabulary, card draft, sync.
- Maintain a documented mapping from MUI components to Compose Material 3 components.
- Keep persistence behind adapters so IndexedDB can later be replaced by Room/SQLite without rewriting domain behavior.

## Component Mapping

| Web (MUI) | Android (Compose) |
| --- | --- |
| `Button` | `Button` / `OutlinedButton` / `TextButton` |
| `TextField` | `OutlinedTextField` |
| `Checkbox` | `Checkbox` |
| `Dialog` | `Dialog` / `AlertDialog` |
| `Select` / `Menu` | `ExposedDropdownMenu` |
| `Autocomplete` | `DropdownMenu` plus filter state |
| `Snackbar` | `Snackbar` / `SnackbarHost` |
| `Tabs` | `PrimaryTabRow` / `SecondaryTabRow` |
| `Pagination` | Paging UI or explicit previous/next controls |
| `Drawer` | `ModalNavigationDrawer` |
| `IconButton` | `IconButton` |

## Migration Principles

- Introduce MUI at the application root with a shared theme before replacing controls.
- Preserve current workflows and visual behavior while migrating each screen.
- Prefer MUI components when they have a clear Compose counterpart.
- Avoid custom popovers, dropdowns, dialogs, or focus-trap code when MUI already provides the behavior.
- Keep custom CSS only for domain-specific presentation such as Chinese typography, pronunciation details, review layout, and dense card content.
- Validate one major workflow at a time rather than waiting for every screen to migrate.

## Decision Challenge Rule

Future feature requests should be challenged when they optimize only for browser implementation speed or a web-wrapper Android strategy.

Ask these questions:

1. Does this request create a Material-compatible interaction that can be reproduced naturally in Compose?
2. Does it depend on browser-only behavior, and if so, is that dependency worth the later native divergence?

If a request clearly conflicts with the native Android goal, prefer the native-compatible alternative or document the tradeoff explicitly before implementation.
