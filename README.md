# Jira – Google Sheets – AppSheet Automation

An automation project that synchronizes Jira issues with Google Sheets and supports request tracking and reporting through AppSheet.

## Overview

This project demonstrates how Jira REST API and Google Apps Script can be used to automate issue synchronization and maintain a centralized tracking spreadsheet.

## Architecture

- **Jira Cloud:** Source of issue and workflow data.
- **Jira REST API v3:** Retrieves issue details and comments.
- **Google Apps Script:** Handles scheduled synchronization and data processing.
- **Google Sheets:** Stores and organizes synchronized issue data.
- **AppSheet:** Provides a no-code interface for request tracking and reporting.

## Key Features

- Initial issue import from Jira.
- Scheduled synchronization using time-driven triggers.
- Detection of newly created and updated issues.
- Existing spreadsheet row updates (upsert).
- Pagination for Jira API results and comments.
- Retry handling for rate limits and temporary server errors.
- Script locking to prevent overlapping executions.
- Synchronization state tracking and periodic full refresh.

## Configuration

Sensitive information is stored in Google Apps Script Properties rather than hardcoded in the source code.

Required properties:

- `JIRA_BASE_URL`
- `JIRA_EMAIL`
- `JIRA_API_TOKEN`
- `SPREADSHEET_ID`

Additional settings, including project key and sheet name, can be configured according to the Jira environment.

## Setup

1. Create a Google Apps Script project.
2. Add the source code from `Code_PUBLIC_MASKED.gs`.
3. Configure the required Script Properties.
4. Replace placeholder custom field mappings with the custom field IDs from your Jira project.
5. Configure project-specific workflow statuses.
6. Connect the Google Sheets document.
7. Run the setup function and authorize the required permissions.

## Technologies

- Jira REST API v3
- Google Apps Script
- Google Sheets
- AppSheet
- JavaScript

## Security Notice

This repository contains an anonymized portfolio version of the source code. Company-specific identifiers, business field mappings, and confidential information have been generalized or replaced with placeholders.

**Note:** The source code requires environment-specific configuration before it can be executed.

## Disclaimer

This project is shared for portfolio and educational purposes. It is not an official Atlassian, Google, or AppSheet product.
