# Monday Priorities - AI-Powered Weekly Priorities App

## Overview

This is an AI-powered productivity application designed to help users manage their weekly priorities by automatically analyzing Google Calendar meetings and Google Drive notes. The app generates executive summaries, extracts action items, and provides an AI chat interface for querying work data. Built as a full-stack TypeScript application with React frontend and Express backend.

## User Preferences

Preferred communication style: Simple, everyday language.

## System Architecture

### Frontend Architecture
- **Framework**: React 18 with TypeScript
- **Routing**: Wouter (lightweight React router)
- **State Management**: TanStack Query (React Query) for server state
- **UI Components**: shadcn/ui component library built on Radix UI primitives
- **Styling**: Tailwind CSS with custom design tokens following Fluent Design principles
- **Build Tool**: Vite with HMR support

**Design System**: The app follows a clean, productivity-focused design inspired by Linear and Notion. Uses Inter font for body text and JetBrains Mono for code. Color scheme uses HSL CSS variables for theming with light/dark mode support.

### Backend Architecture
- **Framework**: Express.js with TypeScript
- **Database**: PostgreSQL with Drizzle ORM
- **API Design**: RESTful JSON APIs under `/api/*` prefix
- **Build**: esbuild for production bundling with selective dependency bundling for cold start optimization

**Key API Routes**:
- `/api/reports/*` - Priority report generation and retrieval
- `/api/meetings/*` - Meeting summaries and details
- `/api/action-items/*` - Action item management
- `/api/notes/*` - Notes from Google Drive
- `/api/conversations/*` - AI chat conversations

### Data Storage
- **Database**: PostgreSQL accessed via Drizzle ORM
- **Schema Location**: `shared/schema.ts` contains all table definitions
- **Key Tables**:
  - `users` - User accounts
  - `priority_reports` - Weekly generated reports with status tracking
  - `meeting_summaries` - Individual meeting analysis with AI-generated summaries
  - `action_items` - Extracted action items linked to meetings
  - `notes` - Synced documents from Google Drive
  - `conversations` / `messages` - AI chat history

### AI Integration
- **Provider**: Google Gemini via Replit AI Integrations
- **Models Used**: 
  - `gemini-2.5-flash` - Fast text generation for summaries
  - `gemini-2.5-flash-image` - Image generation capability
- **Utilities**: Batch processing with rate limiting and retry logic (`server/replit_integrations/batch/`)

### Application Pages
1. **Dashboard** - Weekly priority overview with executive summary and action items
2. **Meetings** - List of analyzed meetings with summaries
3. **Meeting Detail** - Individual meeting with action items
4. **Notes** - Google Drive documents with AI analysis
5. **Chat** - Conversational AI interface for querying work data
6. **Settings** - Connected services configuration

## External Dependencies

### Third-Party Integrations
- **Google Calendar**: OAuth connection via Replit Connectors for calendar event access
- **Google Drive**: OAuth connection via Replit Connectors for document syncing
- **Google Gemini AI**: Text and image generation via Replit AI Integrations (no separate API key needed)

### Key NPM Packages
- `@google/genai` - Google Generative AI client
- `googleapis` - Google Calendar and Drive API access
- `drizzle-orm` / `drizzle-kit` - Database ORM and migrations
- `@tanstack/react-query` - Data fetching and caching
- `date-fns` - Date manipulation
- `zod` - Schema validation
- Full shadcn/ui component suite via Radix UI primitives

### Environment Variables Required
- `DATABASE_URL` - PostgreSQL connection string
- `AI_INTEGRATIONS_GEMINI_API_KEY` - Provided by Replit AI Integrations
- `AI_INTEGRATIONS_GEMINI_BASE_URL` - Gemini API base URL from Replit
- Replit Connector tokens for Google Calendar/Drive (auto-managed)

### Development Commands
- `npm run dev` - Start development server with hot reload
- `npm run build` - Production build
- `npm run db:push` - Push schema changes to database
- `npm run check` - TypeScript type checking