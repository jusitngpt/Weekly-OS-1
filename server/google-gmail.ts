import { google, gmail_v1 } from 'googleapis';

let connectionSettings: any;

async function getAccessToken() {
  if (connectionSettings && connectionSettings.settings.expires_at && new Date(connectionSettings.settings.expires_at).getTime() > Date.now()) {
    return connectionSettings.settings.access_token;
  }
  
  const hostname = process.env.REPLIT_CONNECTORS_HOSTNAME;
  const xReplitToken = process.env.REPL_IDENTITY 
    ? 'repl ' + process.env.REPL_IDENTITY 
    : process.env.WEB_REPL_RENEWAL 
    ? 'depl ' + process.env.WEB_REPL_RENEWAL 
    : null;

  if (!xReplitToken) {
    throw new Error('X_REPLIT_TOKEN not found for repl/depl');
  }

  connectionSettings = await fetch(
    'https://' + hostname + '/api/v2/connection?include_secrets=true&connector_names=google-mail',
    {
      headers: {
        'Accept': 'application/json',
        'X_REPLIT_TOKEN': xReplitToken
      }
    }
  ).then(res => res.json()).then(data => data.items?.[0]);

  const accessToken = connectionSettings?.settings?.access_token || connectionSettings.settings?.oauth?.credentials?.access_token;

  if (!connectionSettings || !accessToken) {
    throw new Error('Gmail not connected');
  }
  return accessToken;
}

export async function getGmailClient(): Promise<gmail_v1.Gmail> {
  const accessToken = await getAccessToken();

  const oauth2Client = new google.auth.OAuth2();
  oauth2Client.setCredentials({
    access_token: accessToken
  });

  return google.gmail({ version: 'v1', auth: oauth2Client });
}

export interface EmailMessage {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  to: string;
  date: Date;
  snippet: string;
  body: string;
  labels: string[];
}

function decodeBase64Url(data: string): string {
  const base64 = data.replace(/-/g, '+').replace(/_/g, '/');
  try {
    return Buffer.from(base64, 'base64').toString('utf-8');
  } catch {
    return '';
  }
}

function getHeader(headers: gmail_v1.Schema$MessagePartHeader[] | undefined, name: string): string {
  if (!headers) return '';
  const header = headers.find(h => h.name?.toLowerCase() === name.toLowerCase());
  return header?.value || '';
}

function extractBody(payload: gmail_v1.Schema$MessagePart | undefined): string {
  if (!payload) return '';
  
  if (payload.body?.data) {
    return decodeBase64Url(payload.body.data);
  }
  
  if (payload.parts) {
    for (const part of payload.parts) {
      if (part.mimeType === 'text/plain' && part.body?.data) {
        return decodeBase64Url(part.body.data);
      }
    }
    for (const part of payload.parts) {
      if (part.mimeType === 'text/html' && part.body?.data) {
        const html = decodeBase64Url(part.body.data);
        return html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
      }
    }
    for (const part of payload.parts) {
      const nested = extractBody(part);
      if (nested) return nested;
    }
  }
  
  return '';
}

export async function getRecentEmails(maxResults: number = 50, daysBack: number = 7): Promise<EmailMessage[]> {
  const gmail = await getGmailClient();
  
  const afterDate = new Date();
  afterDate.setDate(afterDate.getDate() - daysBack);
  const afterTimestamp = Math.floor(afterDate.getTime() / 1000);
  
  const response = await gmail.users.messages.list({
    userId: 'me',
    maxResults,
    q: `after:${afterTimestamp}`,
  });
  
  const messages = response.data.messages || [];
  const emails: EmailMessage[] = [];
  
  for (const msg of messages.slice(0, maxResults)) {
    try {
      const fullMessage = await gmail.users.messages.get({
        userId: 'me',
        id: msg.id!,
        format: 'full',
      });
      
      const payload = fullMessage.data.payload;
      const headers = payload?.headers;
      
      const dateStr = getHeader(headers, 'Date');
      let date: Date;
      try {
        date = new Date(dateStr);
        if (isNaN(date.getTime())) {
          date = new Date();
        }
      } catch {
        date = new Date();
      }
      
      emails.push({
        id: fullMessage.data.id || '',
        threadId: fullMessage.data.threadId || '',
        subject: getHeader(headers, 'Subject'),
        from: getHeader(headers, 'From'),
        to: getHeader(headers, 'To'),
        date,
        snippet: fullMessage.data.snippet || '',
        body: extractBody(payload),
        labels: fullMessage.data.labelIds || [],
      });
    } catch (error) {
      console.error(`Error fetching email ${msg.id}:`, error);
    }
  }
  
  return emails;
}

export async function getEmailsForDateRange(startDate: Date, endDate: Date): Promise<EmailMessage[]> {
  const gmail = await getGmailClient();
  
  const afterTimestamp = Math.floor(startDate.getTime() / 1000);
  const beforeTimestamp = Math.floor(endDate.getTime() / 1000);
  
  const response = await gmail.users.messages.list({
    userId: 'me',
    maxResults: 100,
    q: `after:${afterTimestamp} before:${beforeTimestamp}`,
  });
  
  const messages = response.data.messages || [];
  const emails: EmailMessage[] = [];
  
  for (const msg of messages) {
    try {
      const fullMessage = await gmail.users.messages.get({
        userId: 'me',
        id: msg.id!,
        format: 'full',
      });
      
      const payload = fullMessage.data.payload;
      const headers = payload?.headers;
      
      const dateStr = getHeader(headers, 'Date');
      let date: Date;
      try {
        date = new Date(dateStr);
        if (isNaN(date.getTime())) {
          date = new Date();
        }
      } catch {
        date = new Date();
      }
      
      emails.push({
        id: fullMessage.data.id || '',
        threadId: fullMessage.data.threadId || '',
        subject: getHeader(headers, 'Subject'),
        from: getHeader(headers, 'From'),
        to: getHeader(headers, 'To'),
        date,
        snippet: fullMessage.data.snippet || '',
        body: extractBody(payload),
        labels: fullMessage.data.labelIds || [],
      });
    } catch (error) {
      console.error(`Error fetching email ${msg.id}:`, error);
    }
  }
  
  return emails;
}

export async function searchEmails(query: string, maxResults: number = 20): Promise<EmailMessage[]> {
  const gmail = await getGmailClient();
  
  const response = await gmail.users.messages.list({
    userId: 'me',
    maxResults,
    q: query,
  });
  
  const messages = response.data.messages || [];
  const emails: EmailMessage[] = [];
  
  for (const msg of messages) {
    try {
      const fullMessage = await gmail.users.messages.get({
        userId: 'me',
        id: msg.id!,
        format: 'full',
      });
      
      const payload = fullMessage.data.payload;
      const headers = payload?.headers;
      
      const dateStr = getHeader(headers, 'Date');
      let date: Date;
      try {
        date = new Date(dateStr);
        if (isNaN(date.getTime())) {
          date = new Date();
        }
      } catch {
        date = new Date();
      }
      
      emails.push({
        id: fullMessage.data.id || '',
        threadId: fullMessage.data.threadId || '',
        subject: getHeader(headers, 'Subject'),
        from: getHeader(headers, 'From'),
        to: getHeader(headers, 'To'),
        date,
        snippet: fullMessage.data.snippet || '',
        body: extractBody(payload),
        labels: fullMessage.data.labelIds || [],
      });
    } catch (error) {
      console.error(`Error fetching email ${msg.id}:`, error);
    }
  }
  
  return emails;
}

export async function getEmailThread(threadId: string): Promise<EmailMessage[]> {
  const gmail = await getGmailClient();
  
  const thread = await gmail.users.threads.get({
    userId: 'me',
    id: threadId,
    format: 'full',
  });
  
  const emails: EmailMessage[] = [];
  
  for (const message of thread.data.messages || []) {
    const payload = message.payload;
    const headers = payload?.headers;
    
    const dateStr = getHeader(headers, 'Date');
    let date: Date;
    try {
      date = new Date(dateStr);
      if (isNaN(date.getTime())) {
        date = new Date();
      }
    } catch {
      date = new Date();
    }
    
    emails.push({
      id: message.id || '',
      threadId: message.threadId || '',
      subject: getHeader(headers, 'Subject'),
      from: getHeader(headers, 'From'),
      to: getHeader(headers, 'To'),
      date,
      snippet: message.snippet || '',
      body: extractBody(payload),
      labels: message.labelIds || [],
    });
  }
  
  return emails;
}
