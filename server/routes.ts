import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { getUncachableGoogleCalendarClient } from "./google-calendar";
import { getUncachableGoogleDriveClient, findRelatedFilesForMeeting } from "./google-drive";
import { getEmailsForDateRange, getRecentEmails, searchEmails, type EmailMessage } from "./google-gmail";
import { GoogleGenAI } from "@google/genai";
import { startOfWeek, endOfWeek, subWeeks, format } from "date-fns";
import pLimit from "p-limit";
import type { drive_v3 } from "googleapis";

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
});

// Concurrency limit for parallel processing
const MEETING_CONCURRENCY = 5;
const AI_TIMEOUT_MS = 30000; // 30 seconds timeout for AI calls

// Helper to add timeout to promises
function withTimeout<T>(promise: Promise<T>, ms: number, operation: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`${operation} timed out after ${ms}ms`)), ms)
    ),
  ]);
}

// Type for meeting processing result
interface MeetingFinding {
  title: string;
  date: string;
  customers: string[];
  topics: string[];
  summary: string;
  keyPoints: string[];
  actionItems: string[];
  relatedFiles: string[];
}

// Type for calendar event
interface CalendarEvent {
  id?: string | null;
  summary?: string | null;
  description?: string | null;
  start?: { dateTime?: string | null } | null;
  end?: { dateTime?: string | null } | null;
  attendees?: Array<{ email?: string | null }> | null;
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {

  // ==================== PRIORITY REPORTS ====================

  app.get("/api/reports/latest", async (req, res) => {
    try {
      const report = await storage.getLatestPriorityReport();
      if (!report) {
        return res.json(null);
      }
      const meetings = await storage.getMeetingSummariesByReport(report.id);
      const actionItems = await storage.getActionItemsByReport(report.id);
      res.json({ ...report, meetings, actionItems });
    } catch (error) {
      console.error("Error fetching latest report:", error);
      res.status(500).json({ error: "Failed to fetch report" });
    }
  });

  app.get("/api/reports", async (req, res) => {
    try {
      const reports = await storage.getAllPriorityReports();
      res.json(reports);
    } catch (error) {
      console.error("Error fetching reports:", error);
      res.status(500).json({ error: "Failed to fetch reports" });
    }
  });

  app.post("/api/reports/generate", async (req, res) => {
    try {
      const lastWeekStart = startOfWeek(subWeeks(new Date(), 1), { weekStartsOn: 1 });
      const lastWeekEnd = endOfWeek(subWeeks(new Date(), 1), { weekStartsOn: 1 });

      const report = await storage.createPriorityReport({
        weekStart: lastWeekStart,
        weekEnd: lastWeekEnd,
        status: "processing",
      });

      res.json({ id: report.id, status: "processing" });

      processReport(report.id, lastWeekStart, lastWeekEnd).catch((err) => {
        console.error("Report processing failed:", err);
        storage.updatePriorityReport(report.id, { status: "failed" });
      });
    } catch (error) {
      console.error("Error creating report:", error);
      res.status(500).json({ error: "Failed to generate report" });
    }
  });

  // Process a single meeting and return its findings
  async function processSingleMeeting(
    event: CalendarEvent,
    reportId: number,
    drive: drive_v3.Drive
  ): Promise<MeetingFinding | null> {
    if (!event.id || !event.summary || !event.start?.dateTime || !event.end?.dateTime) {
      return null;
    }

    console.log(`\n--- Processing meeting: ${event.summary} ---`);
    const attendees = event.attendees?.map((a) => a.email || "Unknown") || [];

    let relatedFiles: { id: string; name: string; mimeType: string; webViewLink?: string }[] = [];
    try {
      console.log(`Searching for files related to meeting: ${event.summary}`);
      const meetingContext = {
        title: event.summary,
        description: event.description || undefined,
        attendees: attendees,
        startTime: new Date(event.start.dateTime),
        endTime: new Date(event.end.dateTime),
      };
      const foundFiles = await withTimeout(
        findRelatedFilesForMeeting(drive, meetingContext),
        15000,
        `Drive search for ${event.summary}`
      );
      console.log(`Found ${foundFiles.length} related files for meeting: ${event.summary}`);
      relatedFiles = foundFiles.map((f) => ({
        id: f.id,
        name: f.name,
        mimeType: f.mimeType,
        webViewLink: f.webViewLink,
      }));
    } catch (err) {
      console.log("Could not search Drive files:", err);
    }

    const meeting = await storage.createMeetingSummary({
      reportId,
      calendarEventId: event.id,
      title: event.summary,
      startTime: new Date(event.start.dateTime),
      endTime: new Date(event.end.dateTime),
      attendees,
      relatedFiles,
    });

    try {
      const analysisPrompt = `You are analyzing a single meeting in depth. Extract structured insights.

MEETING DETAILS:
- Title: ${event.summary}
- Date: ${format(new Date(event.start.dateTime), "EEEE, MMMM d, yyyy")}
- Time: ${format(new Date(event.start.dateTime), "h:mm a")} - ${format(new Date(event.end.dateTime), "h:mm a")}
- Duration: ${Math.round((new Date(event.end.dateTime).getTime() - new Date(event.start.dateTime).getTime()) / 60000)} minutes
- Attendees: ${attendees.length > 0 ? attendees.join(", ") : "None listed"}
- Description: ${event.description || "No description"}

RELATED FILES FROM GOOGLE DRIVE (${relatedFiles.length} found):
${relatedFiles.slice(0, 8).map((f) => `- ${f.name} (${f.mimeType})`).join("\n") || "No files found"}

Provide analysis in this exact JSON format:
{
  "customers": ["List customer/client/company names mentioned or implied"],
  "topics": ["Key topics or projects discussed"],
  "summary": "2-3 sentence summary of meeting purpose and context",
  "keyPoints": ["Bullet point 1", "Bullet point 2", "Bullet point 3"],
  "actionItems": ["Specific action with owner if known", "Another action"],
  "priority": "high/medium/low based on business impact"
}

Focus on extracting concrete, actionable insights. Be specific about customer names and project names.`;

      const response = await withTimeout(
        ai.models.generateContent({
          model: "gemini-2.5-flash",
          contents: [{ role: "user", parts: [{ text: analysisPrompt }] }],
        }),
        AI_TIMEOUT_MS,
        `AI analysis for ${event.summary}`
      );

      const analysisText = response.text || "";
      const jsonMatch = analysisText.match(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/) ||
                       analysisText.match(/(\{[\s\S]*\})/);

      interface ParsedMeetingAnalysis {
        customers?: string[];
        topics?: string[];
        summary?: string;
        keyPoints?: string[];
        actionItems?: string[];
        priority?: "high" | "medium" | "low";
      }

      let parsed: ParsedMeetingAnalysis | null = null;
      if (jsonMatch) {
        try {
          const jsonStr = jsonMatch[1] || jsonMatch[0];
          parsed = JSON.parse(jsonStr) as ParsedMeetingAnalysis;
        } catch (parseErr) {
          console.log("JSON parsing failed for meeting:", event.summary, parseErr);
        }
      }

      if (parsed) {
        const keyPointsText = (parsed.keyPoints || []).map((p: string) => `* ${p}`).join("\n");
        const summaryText = `${parsed.summary}\n\n**Key Points:**\n${keyPointsText}`;

        await storage.updateMeetingSummary(meeting.id, {
          summary: summaryText,
          outcomes: (parsed.keyPoints || []).join(" | "),
        });

        // Create action items in parallel
        const actionItemPromises = (parsed.actionItems || [])
          .filter((item): item is string => Boolean(item && item.trim()))
          .map((actionItem) =>
            storage.createActionItem({
              meetingId: meeting.id,
              reportId,
              description: actionItem.trim(),
              priority: parsed!.priority || "medium",
            })
          );
        await Promise.all(actionItemPromises);

        return {
          title: event.summary,
          date: format(new Date(event.start.dateTime), "MMM d"),
          customers: parsed.customers || [],
          topics: parsed.topics || [],
          summary: parsed.summary || "",
          keyPoints: parsed.keyPoints || [],
          actionItems: parsed.actionItems || [],
          relatedFiles: relatedFiles.slice(0, 5).map((f) => f.name),
        };
      } else {
        console.log("Fallback: Adding meeting to findings without structured data:", event.summary);
        await storage.updateMeetingSummary(meeting.id, {
          summary: analysisText.slice(0, 500) || `Meeting: ${event.summary}`,
        });

        return {
          title: event.summary,
          date: format(new Date(event.start.dateTime), "MMM d"),
          customers: [],
          topics: [event.summary],
          summary: analysisText.slice(0, 200) || `Meeting titled "${event.summary}"`,
          keyPoints: [],
          actionItems: [],
          relatedFiles: relatedFiles.slice(0, 5).map((f) => f.name),
        };
      }
    } catch (aiError) {
      console.log("AI analysis failed for meeting:", event.summary, aiError);
      return {
        title: event.summary,
        date: format(new Date(event.start.dateTime), "MMM d"),
        customers: [],
        topics: [],
        summary: `Meeting: ${event.summary} (analysis unavailable)`,
        keyPoints: [],
        actionItems: [],
        relatedFiles: relatedFiles.slice(0, 5).map((f) => f.name),
      };
    }
  }

  async function processReport(reportId: number, weekStart: Date, weekEnd: Date) {
    console.log("Starting report processing for report:", reportId);
    try {
      console.log("Getting Google Calendar client...");
      const calendar = await getUncachableGoogleCalendarClient();
      console.log("Getting Google Drive client...");
      const drive = await getUncachableGoogleDriveClient();
      console.log("Clients obtained, fetching events...");

      const eventsResponse = await calendar.events.list({
        calendarId: "primary",
        timeMin: weekStart.toISOString(),
        timeMax: weekEnd.toISOString(),
        singleEvents: true,
        orderBy: "startTime",
        maxResults: 50,
      });

      const events = eventsResponse.data.items || [];
      console.log(`Found ${events.length} calendar events`);

      // Process meetings in parallel with concurrency limit
      const limit = pLimit(MEETING_CONCURRENCY);
      console.log(`Processing ${events.length} meetings with concurrency limit of ${MEETING_CONCURRENCY}`);

      const meetingPromises = events.map((event) =>
        limit(() => processSingleMeeting(event, reportId, drive))
      );

      const results = await Promise.all(meetingPromises);
      const meetingFindings = results.filter((r): r is MeetingFinding => r !== null);

      console.log(`Successfully processed ${meetingFindings.length} meetings`);

      console.log(`\n--- Synthesizing ${meetingFindings.length} meeting findings ---`);
      
      const allCustomers = Array.from(new Set(meetingFindings.flatMap((m) => m.customers)));
      const allTopics = Array.from(new Set(meetingFindings.flatMap((m) => m.topics)));
      const allActionItems = await storage.getActionItemsByReport(reportId);

      let executiveSummary = "";
      if (meetingFindings.length > 0) {
        try {
          const synthesisPrompt = `You are a synthesis agent creating a scannable weekly priorities report.

WEEK: ${format(weekStart, "MMMM d")} - ${format(weekEnd, "MMMM d, yyyy")}

MEETING FINDINGS (${meetingFindings.length} meetings analyzed):
${meetingFindings.map((m) => `
## ${m.title} (${m.date})
- Customers: ${m.customers.join(", ") || "N/A"}
- Topics: ${m.topics.join(", ") || "General"}
- Summary: ${m.summary}
- Key Points: ${m.keyPoints.join("; ")}
- Actions: ${m.actionItems.join("; ")}
- Related Files: ${m.relatedFiles.join(", ") || "None"}
`).join("\n")}

KEY CUSTOMERS/CLIENTS THIS WEEK: ${allCustomers.join(", ") || "None identified"}
KEY TOPICS/PROJECTS: ${allTopics.join(", ") || "Various"}
TOTAL ACTION ITEMS: ${allActionItems.length}

Create a scannable executive summary with this structure:

**WEEK AT A GLANCE**
[2-3 sentence high-level summary]

**TOP PRIORITIES**
1. [Most urgent priority with context]
2. [Second priority]
3. [Third priority]

**BY CUSTOMER/PROJECT**
[Group insights by customer or project name - 2-3 bullets each for active customers]

**IMMEDIATE ACTIONS NEEDED**
- [Action 1 with deadline if known]
- [Action 2]
- [Action 3]

**CONTEXT FOR NEXT WEEK**
[What to keep in mind going into the next week]

Make it scannable with clear headers, short bullets, and bold text for emphasis.`;

          const summaryResponse = await ai.models.generateContent({
            model: "gemini-2.5-flash",
            contents: [{ role: "user", parts: [{ text: synthesisPrompt }] }],
          });

          executiveSummary = summaryResponse.text || "";
        } catch (err) {
          console.log("Executive summary generation failed:", err);
        }
      }

      await storage.updatePriorityReport(reportId, {
        status: "completed",
        executiveSummary: executiveSummary || "Your weekly priorities report is ready.",
      });
      
      console.log("Report processing completed successfully");
    } catch (error) {
      console.error("Error processing report:", error);
      await storage.updatePriorityReport(reportId, { status: "failed" });
    }
  }

  // ==================== MEETINGS ====================

  app.get("/api/meetings/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const meeting = await storage.getMeetingSummary(id);
      if (!meeting) {
        return res.status(404).json({ error: "Meeting not found" });
      }
      const actionItems = await storage.getActionItemsByMeeting(id);
      res.json({ ...meeting, actionItems });
    } catch (error) {
      console.error("Error fetching meeting:", error);
      res.status(500).json({ error: "Failed to fetch meeting" });
    }
  });

  // ==================== ACTION ITEMS ====================

  app.patch("/api/action-items/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) {
        return res.status(400).json({ error: "Invalid action item ID" });
      }

      const { isComplete, priority, description } = req.body;

      // Type-safe updates object
      const updates: {
        isComplete?: boolean;
        priority?: "high" | "medium" | "low";
        description?: string;
      } = {};

      // Validate and set each field
      if (isComplete !== undefined) {
        if (typeof isComplete !== "boolean") {
          return res.status(400).json({ error: "isComplete must be a boolean" });
        }
        updates.isComplete = isComplete;
      }

      if (priority !== undefined) {
        if (!["high", "medium", "low"].includes(priority)) {
          return res.status(400).json({ error: "priority must be 'high', 'medium', or 'low'" });
        }
        updates.priority = priority;
      }

      if (description !== undefined) {
        if (typeof description !== "string" || description.trim().length === 0) {
          return res.status(400).json({ error: "description must be a non-empty string" });
        }
        updates.description = description.trim();
      }

      if (Object.keys(updates).length === 0) {
        return res.status(400).json({ error: "No valid updates provided" });
      }

      const item = await storage.updateActionItem(id, updates);
      if (!item) {
        return res.status(404).json({ error: "Action item not found" });
      }
      res.json(item);
    } catch (error) {
      console.error("Error updating action item:", error);
      res.status(500).json({ error: "Failed to update action item" });
    }
  });

  // ==================== NOTES ====================

  app.get("/api/notes", async (req, res) => {
    try {
      const notes = await storage.getAllNotes();
      res.json(notes);
    } catch (error) {
      console.error("Error fetching notes:", error);
      res.status(500).json({ error: "Failed to fetch notes" });
    }
  });

  app.post("/api/notes/sync", async (req, res) => {
    try {
      const drive = await getUncachableGoogleDriveClient();

      const filesResponse = await drive.files.list({
        q: "mimeType contains 'application/vnd.google-apps' or mimeType contains 'image/' or mimeType = 'application/pdf' and trashed = false",
        fields: "files(id, name, mimeType, webViewLink, modifiedTime, thumbnailLink)",
        pageSize: 50,
        orderBy: "modifiedTime desc",
      });

      const files = filesResponse.data.files || [];
      const syncedNotes = [];

      for (const file of files) {
        if (!file.id || !file.name) continue;

        const existingNote = await storage.getNoteByDriveId(file.id);
        if (existingNote) {
          await storage.updateNote(existingNote.id, {
            title: file.name,
            mimeType: file.mimeType,
            webViewLink: file.webViewLink,
            thumbnailUrl: file.thumbnailLink,
            modifiedTime: file.modifiedTime ? new Date(file.modifiedTime) : undefined,
          });
          syncedNotes.push(existingNote);
        } else {
          const note = await storage.createNote({
            driveFileId: file.id,
            title: file.name,
            mimeType: file.mimeType,
            webViewLink: file.webViewLink,
            thumbnailUrl: file.thumbnailLink,
            modifiedTime: file.modifiedTime ? new Date(file.modifiedTime) : undefined,
          });
          syncedNotes.push(note);
        }
      }

      res.json({ synced: syncedNotes.length });
    } catch (error) {
      console.error("Error syncing notes:", error);
      res.status(500).json({ error: "Failed to sync notes" });
    }
  });

  app.post("/api/notes/:id/process", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const note = await storage.getNote(id);
      if (!note) {
        return res.status(404).json({ error: "Note not found" });
      }

      const latestReport = await storage.getLatestPriorityReport();
      let meetingsContext = "";
      if (latestReport) {
        const meetings = await storage.getMeetingSummariesByReport(latestReport.id);
        meetingsContext = meetings
          .map((m) => `- ${m.title} (${format(new Date(m.startTime), "MMM d")}): ${m.summary || "No summary"}`)
          .join("\n");
      }

      const prompt = `Analyze this note and provide contextual insights.

Note Title: ${note.title}
File Type: ${note.mimeType}
${note.content ? `Content: ${note.content}` : ""}

Recent Meetings for Context:
${meetingsContext || "No recent meetings available"}

Provide contextual insights that connect this note to the user's work:
1. What is the likely purpose or topic of this note?
2. How might it relate to recent meetings or projects?
3. Any action items or follow-ups suggested by this note?

Be helpful and concise.`;

      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: [{ role: "user", parts: [{ text: prompt }] }],
      });

      const insights = response.text || "Unable to generate insights for this note.";

      const updatedNote = await storage.updateNote(id, {
        contextualInsights: insights,
        processedAt: new Date(),
      });

      res.json(updatedNote);
    } catch (error) {
      console.error("Error processing note:", error);
      res.status(500).json({ error: "Failed to process note" });
    }
  });

  // ==================== EMAILS ====================

  app.get("/api/emails", async (req, res) => {
    try {
      const latestReport = await storage.getLatestPriorityReport();
      if (!latestReport) {
        return res.json([]);
      }
      const emails = await storage.getEmailSummariesByReport(latestReport.id);
      res.json(emails);
    } catch (error) {
      console.error("Error fetching emails:", error);
      res.status(500).json({ error: "Failed to fetch emails" });
    }
  });

  app.get("/api/emails/recent", async (req, res) => {
    try {
      const emails = await getRecentEmails(20, 7);
      res.json(emails.map(e => ({
        id: e.id,
        subject: e.subject,
        from: e.from,
        to: e.to,
        date: e.date,
        snippet: e.snippet,
      })));
    } catch (error) {
      console.error("Error fetching recent emails:", error);
      res.status(500).json({ error: "Failed to fetch emails" });
    }
  });

  app.post("/api/emails/sync", async (req, res) => {
    try {
      const latestReport = await storage.getLatestPriorityReport();
      if (!latestReport) {
        return res.status(400).json({ error: "No report available. Generate a report first." });
      }

      const emails = await getEmailsForDateRange(latestReport.weekStart, latestReport.weekEnd);
      console.log(`Found ${emails.length} emails for the week`);

      const syncedEmails = [];
      for (const email of emails.slice(0, 30)) {
        try {
          const emailSummary = await analyzeEmail(email);
          
          const saved = await storage.createEmailSummary({
            reportId: latestReport.id,
            gmailId: email.id,
            threadId: email.threadId,
            subject: email.subject,
            fromAddress: email.from,
            toAddress: email.to,
            sentAt: email.date,
            snippet: email.snippet,
            summary: emailSummary.summary,
            actionRequired: emailSummary.actionRequired,
            priority: emailSummary.priority,
          });
          syncedEmails.push(saved);
        } catch (err) {
          console.error(`Error processing email ${email.id}:`, err);
        }
      }

      res.json({ synced: syncedEmails.length });
    } catch (error) {
      console.error("Error syncing emails:", error);
      res.status(500).json({ error: "Failed to sync emails" });
    }
  });

  async function analyzeEmail(email: EmailMessage): Promise<{ summary: string; actionRequired: boolean; priority: string }> {
    const prompt = `Analyze this email briefly:

Subject: ${email.subject}
From: ${email.from}
To: ${email.to}
Date: ${format(email.date, "MMMM d, yyyy h:mm a")}
Snippet: ${email.snippet}

Provide in JSON format:
{
  "summary": "1-2 sentence summary of the email's purpose",
  "actionRequired": true/false (does this email require a response or action?),
  "priority": "high"/"medium"/"low" (based on urgency and importance)
}`;

    try {
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: [{ role: "user", parts: [{ text: prompt }] }],
      });

      const text = response.text || "";
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        return {
          summary: parsed.summary || "",
          actionRequired: parsed.actionRequired || false,
          priority: parsed.priority || "medium",
        };
      }
    } catch (err) {
      console.error("AI email analysis failed:", err);
    }

    return {
      summary: email.snippet,
      actionRequired: false,
      priority: "medium",
    };
  }

  // ==================== CONVERSATIONS ====================

  app.get("/api/conversations", async (req, res) => {
    try {
      const conversations = await storage.getAllConversations();
      res.json(conversations);
    } catch (error) {
      console.error("Error fetching conversations:", error);
      res.status(500).json({ error: "Failed to fetch conversations" });
    }
  });

  app.get("/api/conversations/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const conversation = await storage.getConversation(id);
      if (!conversation) {
        return res.status(404).json({ error: "Conversation not found" });
      }
      const messages = await storage.getMessagesByConversation(id);
      res.json({ ...conversation, messages });
    } catch (error) {
      console.error("Error fetching conversation:", error);
      res.status(500).json({ error: "Failed to fetch conversation" });
    }
  });

  app.post("/api/conversations", async (req, res) => {
    try {
      const { title } = req.body;
      const conversation = await storage.createConversation(title || "New Conversation");
      res.status(201).json(conversation);
    } catch (error) {
      console.error("Error creating conversation:", error);
      res.status(500).json({ error: "Failed to create conversation" });
    }
  });

  app.delete("/api/conversations/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      await storage.deleteConversation(id);
      res.status(204).send();
    } catch (error) {
      console.error("Error deleting conversation:", error);
      res.status(500).json({ error: "Failed to delete conversation" });
    }
  });

  app.post("/api/conversations/:id/messages", async (req, res) => {
    try {
      const conversationId = parseInt(req.params.id);
      if (isNaN(conversationId)) {
        return res.status(400).json({ error: "Invalid conversation ID" });
      }

      const { content } = req.body;

      // Validate message content
      if (!content || typeof content !== "string") {
        return res.status(400).json({ error: "Message content is required" });
      }

      const trimmedContent = content.trim();
      if (trimmedContent.length === 0) {
        return res.status(400).json({ error: "Message content cannot be empty" });
      }

      if (trimmedContent.length > 10000) {
        return res.status(400).json({ error: "Message content exceeds maximum length of 10000 characters" });
      }

      await storage.createMessage(conversationId, "user", trimmedContent);

      const messages = await storage.getMessagesByConversation(conversationId);

      const latestReport = await storage.getLatestPriorityReport();
      let contextInfo = "";

      if (latestReport) {
        const meetings = await storage.getMeetingSummariesByReport(latestReport.id);
        const actionItems = await storage.getActionItemsByReport(latestReport.id);
        const notes = await storage.getAllNotes();
        const emails = await storage.getEmailSummariesByReport(latestReport.id);

        contextInfo = `
CONTEXT - User's Weekly Data:

Executive Summary: ${latestReport.executiveSummary || "Not available"}

Recent Meetings (${meetings.length}):
${meetings.slice(0, 5).map((m) => `- ${m.title} (${format(new Date(m.startTime), "MMM d")}): ${m.summary || "No summary"}`).join("\n")}

Pending Action Items (${actionItems.filter((a) => !a.isComplete).length}):
${actionItems.filter((a) => !a.isComplete).slice(0, 5).map((a) => `- [${a.priority}] ${a.description}`).join("\n")}

Recent Emails (${emails.length}):
${emails.slice(0, 5).map((e) => `- ${e.subject} from ${e.fromAddress}: ${e.summary || e.snippet}`).join("\n")}

Recent Notes (${notes.length}):
${notes.slice(0, 5).map((n) => `- ${n.title}`).join("\n")}
`;
      }

      const systemPrompt = `You are an AI assistant for the Monday Priorities app. You help users understand their weekly priorities, meetings, emails, notes, and action items.

${contextInfo}

When responding:
- Be helpful and concise
- Reference specific meetings, notes, or action items when relevant
- Suggest actionable next steps when appropriate
- If asked about something not in the context, acknowledge the limitation`;

      const chatMessages = [
        { role: "user" as const, parts: [{ text: systemPrompt }] },
        { role: "model" as const, parts: [{ text: "I understand. I'm ready to help with your weekly priorities, meetings, notes, and action items. How can I assist you?" }] },
        ...messages.map((m) => ({
          role: m.role === "user" ? "user" as const : "model" as const,
          parts: [{ text: m.content }],
        })),
      ];

      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");

      const stream = await ai.models.generateContentStream({
        model: "gemini-2.5-flash",
        contents: chatMessages,
      });

      let fullResponse = "";

      for await (const chunk of stream) {
        const chunkContent = chunk.text || "";
        if (chunkContent) {
          fullResponse += chunkContent;
          res.write(`data: ${JSON.stringify({ content: chunkContent })}\n\n`);
        }
      }

      await storage.createMessage(conversationId, "assistant", fullResponse);

      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
    } catch (error) {
      console.error("Error sending message:", error);
      if (res.headersSent) {
        res.write(`data: ${JSON.stringify({ error: "Failed to send message" })}\n\n`);
        res.end();
      } else {
        res.status(500).json({ error: "Failed to send message" });
      }
    }
  });

  return httpServer;
}
