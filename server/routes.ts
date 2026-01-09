import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { getUncachableGoogleCalendarClient } from "./google-calendar";
import { getUncachableGoogleDriveClient, findRelatedFilesForMeeting } from "./google-drive";
import { getEmailsForDateRange, getRecentEmails, searchEmails, type EmailMessage } from "./google-gmail";
import { GoogleGenAI } from "@google/genai";
import { startOfWeek, endOfWeek, subWeeks, format } from "date-fns";

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
});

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

      for (const event of events) {
        if (!event.id || !event.summary || !event.start?.dateTime || !event.end?.dateTime) {
          continue;
        }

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
          const foundFiles = await findRelatedFilesForMeeting(drive, meetingContext);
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
          const prompt = `Analyze this meeting and provide a brief summary and key outcomes.

Meeting: ${event.summary}
Date: ${format(new Date(event.start.dateTime), "EEEE, MMMM d, yyyy")}
Time: ${format(new Date(event.start.dateTime), "h:mm a")} - ${format(new Date(event.end.dateTime), "h:mm a")}
Attendees: ${attendees.join(", ")}
Description: ${event.description || "No description provided"}

Provide:
1. A 2-3 sentence summary of what this meeting was likely about
2. Key outcomes or decisions that may have been made
3. List any action items or follow-ups needed (format each as a separate line starting with "- ACTION:")

Be concise and professional.`;

          const response = await ai.models.generateContent({
            model: "gemini-2.5-flash",
            contents: [{ role: "user", parts: [{ text: prompt }] }],
          });

          const analysisText = response.text || "";
          
          const lines = analysisText.split("\n");
          const actionLines = lines.filter((line) => line.trim().startsWith("- ACTION:"));
          const summaryLines = lines.filter((line) => !line.trim().startsWith("- ACTION:"));

          await storage.updateMeetingSummary(meeting.id, {
            summary: summaryLines.slice(0, 5).join("\n").trim(),
            outcomes: summaryLines.slice(5).join("\n").trim() || undefined,
          });

          for (const actionLine of actionLines) {
            const description = actionLine.replace("- ACTION:", "").trim();
            if (description) {
              const isHighPriority = description.toLowerCase().includes("urgent") ||
                description.toLowerCase().includes("asap") ||
                description.toLowerCase().includes("immediately");

              await storage.createActionItem({
                meetingId: meeting.id,
                reportId,
                description,
                priority: isHighPriority ? "high" : "medium",
              });
            }
          }
        } catch (aiError) {
          console.log("AI analysis failed for meeting:", event.summary, aiError);
        }
      }

      const meetings = await storage.getMeetingSummariesByReport(reportId);
      const actionItems = await storage.getActionItemsByReport(reportId);

      let executiveSummary = "";
      if (meetings.length > 0) {
        try {
          const summaryPrompt = `Create a brief executive summary for a weekly priorities document.

Week: ${format(weekStart, "MMMM d")} - ${format(weekEnd, "MMMM d, yyyy")}

Meetings this week (${meetings.length} total):
${meetings.map((m) => `- ${m.title}: ${m.summary || "No summary"}`).join("\n")}

Action items (${actionItems.length} total):
${actionItems.slice(0, 10).map((a) => `- [${a.priority}] ${a.description}`).join("\n")}

Write a 3-4 sentence executive summary highlighting the most important priorities and action items for the upcoming week. Focus on what needs immediate attention.`;

          const summaryResponse = await ai.models.generateContent({
            model: "gemini-2.5-flash",
            contents: [{ role: "user", parts: [{ text: summaryPrompt }] }],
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
      const { isComplete, priority, description } = req.body;
      const updates: any = {};
      if (isComplete !== undefined) updates.isComplete = isComplete;
      if (priority !== undefined) updates.priority = priority;
      if (description !== undefined) updates.description = description;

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
      const { content } = req.body;

      await storage.createMessage(conversationId, "user", content);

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
