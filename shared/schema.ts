import { sql } from "drizzle-orm";
import { pgTable, text, varchar, serial, integer, timestamp, boolean, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// Users table
export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  username: text("username").notNull().unique(),
  password: text("password").notNull(),
});

export const insertUserSchema = createInsertSchema(users).pick({
  username: true,
  password: true,
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof users.$inferSelect;

// Priority Reports - Generated each Monday
export const priorityReports = pgTable("priority_reports", {
  id: serial("id").primaryKey(),
  weekStart: timestamp("week_start").notNull(),
  weekEnd: timestamp("week_end").notNull(),
  executiveSummary: text("executive_summary"),
  status: text("status").notNull().default("pending"), // pending, processing, completed, failed
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertPriorityReportSchema = createInsertSchema(priorityReports).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertPriorityReport = z.infer<typeof insertPriorityReportSchema>;
export type PriorityReport = typeof priorityReports.$inferSelect;

// Meeting Summaries - Individual meetings analyzed
export const meetingSummaries = pgTable("meeting_summaries", {
  id: serial("id").primaryKey(),
  reportId: integer("report_id").references(() => priorityReports.id, { onDelete: "cascade" }),
  calendarEventId: text("calendar_event_id").notNull(),
  title: text("title").notNull(),
  startTime: timestamp("start_time").notNull(),
  endTime: timestamp("end_time").notNull(),
  attendees: jsonb("attendees").$type<string[]>().default([]),
  summary: text("summary"),
  outcomes: text("outcomes"),
  relatedFiles: jsonb("related_files").$type<{ id: string; name: string; mimeType: string; webViewLink?: string }[]>().default([]),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertMeetingSummarySchema = createInsertSchema(meetingSummaries).omit({
  id: true,
  createdAt: true,
});

export type InsertMeetingSummary = z.infer<typeof insertMeetingSummarySchema>;
export type MeetingSummary = typeof meetingSummaries.$inferSelect;

// Action Items - Extracted from meetings
export const actionItems = pgTable("action_items", {
  id: serial("id").primaryKey(),
  meetingId: integer("meeting_id").references(() => meetingSummaries.id, { onDelete: "cascade" }),
  reportId: integer("report_id").references(() => priorityReports.id, { onDelete: "cascade" }),
  description: text("description").notNull(),
  assignee: text("assignee"),
  priority: text("priority").notNull().default("medium"), // high, medium, low
  isComplete: boolean("is_complete").default(false),
  dueDate: timestamp("due_date"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertActionItemSchema = createInsertSchema(actionItems).omit({
  id: true,
  createdAt: true,
});

export type InsertActionItem = z.infer<typeof insertActionItemSchema>;
export type ActionItem = typeof actionItems.$inferSelect;

// Notes - From notes folder
export const notes = pgTable("notes", {
  id: serial("id").primaryKey(),
  driveFileId: text("drive_file_id").notNull().unique(),
  title: text("title").notNull(),
  content: text("content"),
  contextualInsights: text("contextual_insights"),
  relatedMeetingIds: jsonb("related_meeting_ids").$type<number[]>().default([]),
  mimeType: text("mime_type"),
  thumbnailUrl: text("thumbnail_url"),
  webViewLink: text("web_view_link"),
  modifiedTime: timestamp("modified_time"),
  processedAt: timestamp("processed_at"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertNoteSchema = createInsertSchema(notes).omit({
  id: true,
  createdAt: true,
});

export type InsertNote = z.infer<typeof insertNoteSchema>;
export type Note = typeof notes.$inferSelect;

// Email Summaries - Analyzed emails for the week
export const emailSummaries = pgTable("email_summaries", {
  id: serial("id").primaryKey(),
  reportId: integer("report_id").references(() => priorityReports.id, { onDelete: "cascade" }),
  gmailId: text("gmail_id").notNull(),
  threadId: text("thread_id"),
  subject: text("subject").notNull(),
  fromAddress: text("from_address").notNull(),
  toAddress: text("to_address"),
  sentAt: timestamp("sent_at").notNull(),
  snippet: text("snippet"),
  summary: text("summary"),
  actionRequired: boolean("action_required").default(false),
  priority: text("priority").default("medium"), // high, medium, low
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertEmailSummarySchema = createInsertSchema(emailSummaries).omit({
  id: true,
  createdAt: true,
});

export type InsertEmailSummary = z.infer<typeof insertEmailSummarySchema>;
export type EmailSummary = typeof emailSummaries.$inferSelect;

// Chat Conversations
export const conversations = pgTable("conversations", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertConversationSchema = createInsertSchema(conversations).omit({
  id: true,
  createdAt: true,
});

export type InsertConversation = z.infer<typeof insertConversationSchema>;
export type Conversation = typeof conversations.$inferSelect;

// Chat Messages
export const messages = pgTable("messages", {
  id: serial("id").primaryKey(),
  conversationId: integer("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
  role: text("role").notNull(), // user, assistant
  content: text("content").notNull(),
  attachments: jsonb("attachments").$type<{ type: string; id: string; title: string }[]>().default([]),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertMessageSchema = createInsertSchema(messages).omit({
  id: true,
  createdAt: true,
});

export type InsertMessage = z.infer<typeof insertMessageSchema>;
export type Message = typeof messages.$inferSelect;
