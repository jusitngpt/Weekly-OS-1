# Design Guidelines: AI-Powered Weekly Priorities App

## Design Approach

**Selected Approach:** Design System (Fluent Design) with productivity tool references (Linear, Notion)

**Justification:** This is a utility-focused, information-dense productivity application where clarity, efficiency, and consistent patterns are paramount. The app handles complex data (meetings, notes, action items) requiring structured, scannable layouts.

**Key References:** Linear (clean data hierarchy), Notion (flexible content display), Microsoft 365 (enterprise familiarity)

---

## Core Design Elements

### Typography
- **Primary Font:** Inter (via Google Fonts CDN)
- **Hierarchy:**
  - H1: 32px/40px, font-semibold (Page titles: "Monday Priorities")
  - H2: 24px/32px, font-semibold (Section headers: "Action Items", "Meeting Summaries")
  - H3: 18px/28px, font-medium (Card titles, meeting names)
  - Body: 15px/24px, font-normal (Content, descriptions)
  - Small: 13px/20px, font-normal (Metadata, timestamps, tags)
  - Mono: 'JetBrains Mono' for code/file paths (14px)

### Layout System
- **Spacing Units:** Tailwind primitives - 2, 4, 6, 8, 12, 16, 24
- **Container:** max-w-7xl with px-6 for main content area
- **Grid:** 12-column responsive grid for dashboard layout

---

## Application Structure

### 1. Main Dashboard (Monday Morning View)
**Layout:** Sidebar + Main Content (2-column: sidebar w-64, main flex-1)

**Sidebar:**
- Fixed navigation: Dashboard, Meetings, Notes, Chat, Settings
- Icons from Heroicons (outline style)
- Compact spacing (py-2 between items)

**Main Content:**
- Top bar: Date selector, refresh status, user profile (h-16, px-6, border-b)
- Priority section: Full-width alert-style banner highlighting urgent action items (p-6, mb-8)
- Content grid: 2-column layout (grid-cols-1 lg:grid-cols-2, gap-6)

### 2. Priority Cards
**Card Structure:**
- Container: rounded-lg border p-6 mb-4
- Header: Meeting title (H3) + timestamp + attendee count (flex justify-between items-start)
- Body: Executive summary (2-3 lines, text-ellipsis if longer)
- Action items list: Checkbox + item text, bullet points with pl-6
- Footer: Tags (rounded-full px-3 py-1 text-sm) + "View Details" link

### 3. Meeting Details View
**Full-page overlay or side panel:**
- Header: Meeting title, date, attendees (grid-cols-2 on desktop)
- Sections with clear dividers (border-t pt-6 mt-6):
  - Attendees (avatar grid)
  - Summary paragraph
  - Action items (numbered list with checkboxes)
  - Related files (file icon + name + size, stacked list with py-3)
  - Call recording player (if available)

### 4. Notes Contextualizer Interface
**Split view layout:**
- Left pane (w-1/3): Notes list with thumbnails
  - Search bar at top (h-12)
  - Scrollable note cards (p-4, border-b)
  - Preview: thumbnail + title + date
- Right pane (flex-1): Selected note detail
  - Full note content with proper spacing
  - Contextual insights panel (border-l, pl-6) showing related meetings

### 5. Chat Interface
**Bottom-anchored or dedicated page:**
- Message container: max-w-3xl mx-auto
- User messages: Right-aligned, rounded-2xl rounded-br-sm, px-4 py-3, max-w-[80%]
- AI responses: Left-aligned, rounded-2xl rounded-bl-sm, px-4 py-3, max-w-[80%]
- Rich content cards for surfaced insights:
  - File previews (h-24, border, rounded-lg, p-4)
  - Meeting snippets (same card structure as dashboard)
  - Email excerpts (quoted style with border-l-4 pl-4)
- Input area: Fixed bottom, h-20, px-6, border-t
  - Textarea with px-4 py-3, rounded-lg
  - Send button (icon only, right-aligned)

---

## Component Library

### Navigation
- Sidebar: Vertical nav with icon + label, active state with subtle border-l-2
- Top bar: Horizontal layout with actions right-aligned

### Forms & Inputs
- Text inputs: h-12, px-4, rounded-lg, border
- Checkboxes: 20px square, rounded-sm
- Search: Icon prefix (left-aligned, pl-10)
- Buttons: Primary (h-10 px-6 rounded-lg font-medium), Secondary (same with border)

### Data Displays
- Tables: For meeting lists if needed (border-separate border-spacing-0)
- Lists: Stacked with py-3 spacing, border-b between items
- Tags: Inline-flex items-center px-3 py-1 rounded-full text-sm
- Avatars: 32px circle for individuals, overlapping stack for groups

### Overlays
- Modal: max-w-2xl, rounded-xl, p-8, centered
- Toast notifications: Fixed top-right, stacked with gap-2, slide-in animation
- Dropdown menus: rounded-lg, py-2, shadow-lg

---

## Interaction Patterns

### Priority Indicators
- High: Exclamation icon, positioned left of item
- Medium: Dash icon
- Low: No icon

### Loading States
- Skeleton screens for dashboard cards (animated pulse)
- Spinner for chat responses (16px, centered in message bubble)
- Progress bar for file processing (h-1, rounded-full)

### Empty States
- Centered content with illustration placeholder comment
- Descriptive text (max-w-sm mx-auto text-center)
- Primary action button

---

## Responsive Behavior

**Desktop (lg+):** Full sidebar + 2-column content grid
**Tablet (md):** Collapsible sidebar (icon only) + single column content
**Mobile:** Hidden sidebar (hamburger menu) + stacked single column, chat input fixed bottom with safe-area-inset-bottom

---

## Accessibility
- All interactive elements: min-h-[44px] touch targets
- Focus visible: ring-2 ring-offset-2 on all inputs/buttons
- ARIA labels on icon-only buttons
- Skip to main content link
- Semantic HTML throughout