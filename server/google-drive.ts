// Google Drive Integration - connection:conn_google-drive_01K7Q5BBW4MYJK9AWARHFBR2Z3
import { google, drive_v3 } from 'googleapis';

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
    'https://' + hostname + '/api/v2/connection?include_secrets=true&connector_names=google-drive',
    {
      headers: {
        'Accept': 'application/json',
        'X_REPLIT_TOKEN': xReplitToken
      }
    }
  ).then(res => res.json()).then(data => data.items?.[0]);

  const accessToken = connectionSettings?.settings?.access_token || connectionSettings.settings?.oauth?.credentials?.access_token;

  if (!connectionSettings || !accessToken) {
    throw new Error('Google Drive not connected');
  }
  return accessToken;
}

export async function getUncachableGoogleDriveClient() {
  const accessToken = await getAccessToken();

  const oauth2Client = new google.auth.OAuth2();
  oauth2Client.setCredentials({
    access_token: accessToken
  });

  return google.drive({ version: 'v3', auth: oauth2Client });
}

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  webViewLink?: string;
  modifiedTime?: string;
  viewedByMeTime?: string;
  relevanceScore?: number;
  matchType?: 'time-based' | 'recent-activity' | 'content-match' | 'name-match';
}

interface MeetingContext {
  title: string;
  description?: string;
  attendees?: string[];
  startTime: Date;
  endTime: Date;
}

export async function findRelatedFilesForMeeting(
  drive: drive_v3.Drive,
  meeting: MeetingContext
): Promise<DriveFile[]> {
  const allFiles: Map<string, DriveFile> = new Map();
  
  const fileFields = 'files(id, name, mimeType, webViewLink, modifiedTime, viewedByMeTime)';
  
  const searchPromises: Promise<void>[] = [];

  // 1. Search for files modified around meeting time (1 day window)
  searchPromises.push(
    searchFilesNearMeetingTime(drive, meeting, fileFields)
      .then(files => {
        for (const file of files) {
          if (!allFiles.has(file.id)) {
            allFiles.set(file.id, { ...file, matchType: 'time-based', relevanceScore: 3 });
          }
        }
      })
      .catch(err => console.log('Time-based search failed:', err.message))
  );

  // 2. Search for files with recent activity (last 7 days)
  searchPromises.push(
    searchRecentlyActiveFiles(drive, fileFields)
      .then(files => {
        for (const file of files) {
          if (!allFiles.has(file.id)) {
            allFiles.set(file.id, { ...file, matchType: 'recent-activity', relevanceScore: 2 });
          }
        }
      })
      .catch(err => console.log('Recent activity search failed:', err.message))
  );

  // 3. Full-text content search based on meeting title keywords
  searchPromises.push(
    searchByMeetingContent(drive, meeting, fileFields)
      .then(files => {
        for (const file of files) {
          if (!allFiles.has(file.id)) {
            allFiles.set(file.id, { ...file, matchType: 'content-match', relevanceScore: 4 });
          } else {
            const existing = allFiles.get(file.id)!;
            existing.relevanceScore = (existing.relevanceScore || 0) + 2;
          }
        }
      })
      .catch(err => console.log('Content search failed:', err.message))
  );

  // 4. Name-based search using meeting title
  searchPromises.push(
    searchByMeetingName(drive, meeting, fileFields)
      .then(files => {
        for (const file of files) {
          if (!allFiles.has(file.id)) {
            allFiles.set(file.id, { ...file, matchType: 'name-match', relevanceScore: 5 });
          } else {
            const existing = allFiles.get(file.id)!;
            existing.relevanceScore = (existing.relevanceScore || 0) + 3;
          }
        }
      })
      .catch(err => console.log('Name search failed:', err.message))
  );

  await Promise.all(searchPromises);

  // Convert to array and sort by:
  // 1. Relevance score (higher is better)
  // 2. Then by viewedByMeTime (most recently viewed first)
  const sortedFiles = Array.from(allFiles.values())
    .sort((a, b) => {
      const scoreA = a.relevanceScore || 0;
      const scoreB = b.relevanceScore || 0;
      if (scoreB !== scoreA) return scoreB - scoreA;
      
      const viewedA = a.viewedByMeTime ? new Date(a.viewedByMeTime).getTime() : 0;
      const viewedB = b.viewedByMeTime ? new Date(b.viewedByMeTime).getTime() : 0;
      return viewedB - viewedA;
    })
    .slice(0, 10);

  return sortedFiles;
}

async function searchFilesNearMeetingTime(
  drive: drive_v3.Drive,
  meeting: MeetingContext,
  fileFields: string
): Promise<DriveFile[]> {
  const dayBefore = new Date(meeting.startTime);
  dayBefore.setDate(dayBefore.getDate() - 1);
  
  const dayAfter = new Date(meeting.endTime);
  dayAfter.setDate(dayAfter.getDate() + 1);

  const query = `modifiedTime >= '${dayBefore.toISOString()}' and modifiedTime <= '${dayAfter.toISOString()}' and trashed = false`;
  
  const response = await drive.files.list({
    q: query,
    fields: fileFields,
    pageSize: 20,
    orderBy: 'viewedByMeTime desc',
  });

  return (response.data.files || []).map(f => ({
    id: f.id || '',
    name: f.name || '',
    mimeType: f.mimeType || '',
    webViewLink: f.webViewLink || undefined,
    modifiedTime: f.modifiedTime || undefined,
    viewedByMeTime: f.viewedByMeTime || undefined,
  }));
}

async function searchRecentlyActiveFiles(
  drive: drive_v3.Drive,
  fileFields: string
): Promise<DriveFile[]> {
  const oneWeekAgo = new Date();
  oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);

  const query = `viewedByMeTime >= '${oneWeekAgo.toISOString()}' and trashed = false`;
  
  const response = await drive.files.list({
    q: query,
    fields: fileFields,
    pageSize: 30,
    orderBy: 'viewedByMeTime desc',
  });

  return (response.data.files || []).map(f => ({
    id: f.id || '',
    name: f.name || '',
    mimeType: f.mimeType || '',
    webViewLink: f.webViewLink || undefined,
    modifiedTime: f.modifiedTime || undefined,
    viewedByMeTime: f.viewedByMeTime || undefined,
  }));
}

async function searchByMeetingContent(
  drive: drive_v3.Drive,
  meeting: MeetingContext,
  fileFields: string
): Promise<DriveFile[]> {
  const keywords = extractKeywords(meeting.title, meeting.description);
  
  if (keywords.length === 0) return [];

  const keywordQueries = keywords
    .slice(0, 5)
    .map(kw => `fullText contains '${kw.replace(/'/g, "\\'")}'`);
  
  const query = `(${keywordQueries.join(' or ')}) and trashed = false`;
  
  const response = await drive.files.list({
    q: query,
    fields: fileFields,
    pageSize: 15,
  });

  return (response.data.files || []).map(f => ({
    id: f.id || '',
    name: f.name || '',
    mimeType: f.mimeType || '',
    webViewLink: f.webViewLink || undefined,
    modifiedTime: f.modifiedTime || undefined,
    viewedByMeTime: f.viewedByMeTime || undefined,
  }));
}

async function searchByMeetingName(
  drive: drive_v3.Drive,
  meeting: MeetingContext,
  fileFields: string
): Promise<DriveFile[]> {
  const keywords = extractKeywords(meeting.title, meeting.description);
  
  if (keywords.length === 0) return [];

  const searchQueries: string[] = [];
  
  for (const keyword of keywords.slice(0, 3)) {
    searchQueries.push(`name contains '${keyword.replace(/'/g, "\\'")}'`);
  }
  
  if (searchQueries.length === 0) return [];

  const query = `(${searchQueries.join(' or ')}) and trashed = false`;
  
  const response = await drive.files.list({
    q: query,
    fields: fileFields,
    pageSize: 15,
    orderBy: 'viewedByMeTime desc',
  });

  return (response.data.files || []).map(f => ({
    id: f.id || '',
    name: f.name || '',
    mimeType: f.mimeType || '',
    webViewLink: f.webViewLink || undefined,
    modifiedTime: f.modifiedTime || undefined,
    viewedByMeTime: f.viewedByMeTime || undefined,
  }));
}

function extractKeywords(title: string, description?: string): string[] {
  const stopWords = new Set([
    'a', 'an', 'the', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for',
    'of', 'with', 'by', 'from', 'as', 'is', 'was', 'are', 'were', 'been',
    'be', 'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would',
    'could', 'should', 'may', 'might', 'must', 'shall', 'can', 'need',
    'this', 'that', 'these', 'those', 'i', 'you', 'he', 'she', 'it',
    'we', 'they', 'what', 'which', 'who', 'when', 'where', 'why', 'how',
    'all', 'each', 'every', 'both', 'few', 'more', 'most', 'other', 'some',
    'such', 'no', 'not', 'only', 'own', 'same', 'so', 'than', 'too',
    'very', 'just', 'ooo', 'meeting', 'call', 'sync', 'check', 'review',
    'weekly', 'daily', 'monthly', 'update', 'standup', 'stand-up'
  ]);

  const text = `${title} ${description || ''}`.toLowerCase();
  
  const words = text
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(word => 
      word.length > 2 && 
      !stopWords.has(word) && 
      !/^\d+$/.test(word)
    );

  const uniqueWords = Array.from(new Set(words));
  
  return uniqueWords.slice(0, 10);
}
