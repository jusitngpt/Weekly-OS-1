import {
  users,
  priorityReports,
  meetingSummaries,
  actionItems,
  notes,
  emailSummaries,
  conversations,
  messages,
  type User,
  type InsertUser,
  type PriorityReport,
  type InsertPriorityReport,
  type MeetingSummary,
  type InsertMeetingSummary,
  type ActionItem,
  type InsertActionItem,
  type Note,
  type InsertNote,
  type EmailSummary,
  type InsertEmailSummary,
  type Conversation,
  type InsertConversation,
  type Message,
  type InsertMessage,
} from "@shared/schema";
import { db } from "./db";
import { eq, desc, and, gte, lte } from "drizzle-orm";

export interface IStorage {
  // Users
  getUser(id: string): Promise<User | undefined>;
  getUserByUsername(username: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;

  // Priority Reports
  getPriorityReport(id: number): Promise<PriorityReport | undefined>;
  getLatestPriorityReport(): Promise<PriorityReport | undefined>;
  getAllPriorityReports(): Promise<PriorityReport[]>;
  createPriorityReport(report: InsertPriorityReport): Promise<PriorityReport>;
  updatePriorityReport(id: number, updates: Partial<InsertPriorityReport>): Promise<PriorityReport | undefined>;

  // Meeting Summaries
  getMeetingSummary(id: number): Promise<MeetingSummary | undefined>;
  getMeetingSummariesByReport(reportId: number): Promise<MeetingSummary[]>;
  createMeetingSummary(summary: InsertMeetingSummary): Promise<MeetingSummary>;
  updateMeetingSummary(id: number, updates: Partial<InsertMeetingSummary>): Promise<MeetingSummary | undefined>;

  // Action Items
  getActionItem(id: number): Promise<ActionItem | undefined>;
  getActionItemsByReport(reportId: number): Promise<ActionItem[]>;
  getActionItemsByMeeting(meetingId: number): Promise<ActionItem[]>;
  getIncompleteActionItems(): Promise<ActionItem[]>;
  createActionItem(item: InsertActionItem): Promise<ActionItem>;
  updateActionItem(id: number, updates: Partial<InsertActionItem>): Promise<ActionItem | undefined>;

  // Notes
  getNote(id: number): Promise<Note | undefined>;
  getNoteByDriveId(driveFileId: string): Promise<Note | undefined>;
  getAllNotes(): Promise<Note[]>;
  createNote(note: InsertNote): Promise<Note>;
  updateNote(id: number, updates: Partial<InsertNote>): Promise<Note | undefined>;

  // Email Summaries
  getEmailSummary(id: number): Promise<EmailSummary | undefined>;
  getEmailSummariesByReport(reportId: number): Promise<EmailSummary[]>;
  createEmailSummary(email: InsertEmailSummary): Promise<EmailSummary>;
  updateEmailSummary(id: number, updates: Partial<InsertEmailSummary>): Promise<EmailSummary | undefined>;

  // Conversations
  getConversation(id: number): Promise<Conversation | undefined>;
  getAllConversations(): Promise<Conversation[]>;
  createConversation(title: string): Promise<Conversation>;
  deleteConversation(id: number): Promise<void>;

  // Messages
  getMessagesByConversation(conversationId: number): Promise<Message[]>;
  createMessage(conversationId: number, role: string, content: string, attachments?: { type: string; id: string; title: string }[]): Promise<Message>;
}

export class DatabaseStorage implements IStorage {
  // Users
  async getUser(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user || undefined;
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.username, username));
    return user || undefined;
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    const [user] = await db.insert(users).values(insertUser).returning();
    return user;
  }

  // Priority Reports
  async getPriorityReport(id: number): Promise<PriorityReport | undefined> {
    const [report] = await db.select().from(priorityReports).where(eq(priorityReports.id, id));
    return report || undefined;
  }

  async getLatestPriorityReport(): Promise<PriorityReport | undefined> {
    const [report] = await db.select().from(priorityReports).orderBy(desc(priorityReports.createdAt)).limit(1);
    return report || undefined;
  }

  async getAllPriorityReports(): Promise<PriorityReport[]> {
    return db.select().from(priorityReports).orderBy(desc(priorityReports.createdAt));
  }

  async createPriorityReport(report: InsertPriorityReport): Promise<PriorityReport> {
    const [created] = await db.insert(priorityReports).values(report).returning();
    return created;
  }

  async updatePriorityReport(id: number, updates: Partial<InsertPriorityReport>): Promise<PriorityReport | undefined> {
    const [updated] = await db.update(priorityReports).set(updates).where(eq(priorityReports.id, id)).returning();
    return updated || undefined;
  }

  // Meeting Summaries
  async getMeetingSummary(id: number): Promise<MeetingSummary | undefined> {
    const [summary] = await db.select().from(meetingSummaries).where(eq(meetingSummaries.id, id));
    return summary || undefined;
  }

  async getMeetingSummariesByReport(reportId: number): Promise<MeetingSummary[]> {
    return db.select().from(meetingSummaries).where(eq(meetingSummaries.reportId, reportId)).orderBy(meetingSummaries.startTime);
  }

  async createMeetingSummary(summary: InsertMeetingSummary): Promise<MeetingSummary> {
    const [created] = await db.insert(meetingSummaries).values(summary).returning();
    return created;
  }

  async updateMeetingSummary(id: number, updates: Partial<InsertMeetingSummary>): Promise<MeetingSummary | undefined> {
    const [updated] = await db.update(meetingSummaries).set(updates).where(eq(meetingSummaries.id, id)).returning();
    return updated || undefined;
  }

  // Action Items
  async getActionItem(id: number): Promise<ActionItem | undefined> {
    const [item] = await db.select().from(actionItems).where(eq(actionItems.id, id));
    return item || undefined;
  }

  async getActionItemsByReport(reportId: number): Promise<ActionItem[]> {
    return db.select().from(actionItems).where(eq(actionItems.reportId, reportId)).orderBy(actionItems.priority);
  }

  async getActionItemsByMeeting(meetingId: number): Promise<ActionItem[]> {
    return db.select().from(actionItems).where(eq(actionItems.meetingId, meetingId));
  }

  async getIncompleteActionItems(): Promise<ActionItem[]> {
    return db.select().from(actionItems).where(eq(actionItems.isComplete, false)).orderBy(actionItems.priority);
  }

  async createActionItem(item: InsertActionItem): Promise<ActionItem> {
    const [created] = await db.insert(actionItems).values(item).returning();
    return created;
  }

  async updateActionItem(id: number, updates: Partial<InsertActionItem>): Promise<ActionItem | undefined> {
    const [updated] = await db.update(actionItems).set(updates).where(eq(actionItems.id, id)).returning();
    return updated || undefined;
  }

  // Notes
  async getNote(id: number): Promise<Note | undefined> {
    const [note] = await db.select().from(notes).where(eq(notes.id, id));
    return note || undefined;
  }

  async getNoteByDriveId(driveFileId: string): Promise<Note | undefined> {
    const [note] = await db.select().from(notes).where(eq(notes.driveFileId, driveFileId));
    return note || undefined;
  }

  async getAllNotes(): Promise<Note[]> {
    return db.select().from(notes).orderBy(desc(notes.modifiedTime));
  }

  async createNote(note: InsertNote): Promise<Note> {
    const [created] = await db.insert(notes).values(note).returning();
    return created;
  }

  async updateNote(id: number, updates: Partial<InsertNote>): Promise<Note | undefined> {
    const [updated] = await db.update(notes).set(updates).where(eq(notes.id, id)).returning();
    return updated || undefined;
  }

  // Email Summaries
  async getEmailSummary(id: number): Promise<EmailSummary | undefined> {
    const [email] = await db.select().from(emailSummaries).where(eq(emailSummaries.id, id));
    return email || undefined;
  }

  async getEmailSummariesByReport(reportId: number): Promise<EmailSummary[]> {
    return db.select().from(emailSummaries).where(eq(emailSummaries.reportId, reportId)).orderBy(desc(emailSummaries.sentAt));
  }

  async createEmailSummary(email: InsertEmailSummary): Promise<EmailSummary> {
    const [created] = await db.insert(emailSummaries).values(email).returning();
    return created;
  }

  async updateEmailSummary(id: number, updates: Partial<InsertEmailSummary>): Promise<EmailSummary | undefined> {
    const [updated] = await db.update(emailSummaries).set(updates).where(eq(emailSummaries.id, id)).returning();
    return updated || undefined;
  }

  // Conversations
  async getConversation(id: number): Promise<Conversation | undefined> {
    const [conversation] = await db.select().from(conversations).where(eq(conversations.id, id));
    return conversation || undefined;
  }

  async getAllConversations(): Promise<Conversation[]> {
    return db.select().from(conversations).orderBy(desc(conversations.createdAt));
  }

  async createConversation(title: string): Promise<Conversation> {
    const [conversation] = await db.insert(conversations).values({ title }).returning();
    return conversation;
  }

  async deleteConversation(id: number): Promise<void> {
    await db.delete(messages).where(eq(messages.conversationId, id));
    await db.delete(conversations).where(eq(conversations.id, id));
  }

  // Messages
  async getMessagesByConversation(conversationId: number): Promise<Message[]> {
    return db.select().from(messages).where(eq(messages.conversationId, conversationId)).orderBy(messages.createdAt);
  }

  async createMessage(conversationId: number, role: string, content: string, attachments?: { type: string; id: string; title: string }[]): Promise<Message> {
    const [message] = await db.insert(messages).values({
      conversationId,
      role,
      content,
      attachments: attachments || [],
    }).returning();
    return message;
  }
}

export const storage = new DatabaseStorage();
