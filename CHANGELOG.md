# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]
- Added flag type support. Draft results now include `flagType` (0-6) and `flagColor` (Orange, Red, Purple, Blue, Yellow, Green, Gray). `drafts_create_draft` accepts an optional `flagType` as a number or color name, and setting it also flags the draft; the CLI `create` command accepts `--flag-type`.
- `drafts_flag` accepts an optional `flagType` to change a draft's flag color; `flagged` is now optional and defaults to `true` when `flagType` is given. The CLI `flag` command accepts `--flag-type`.

## [1.0.7]
- Added command line interface support. See README for installation details.

## [1.0.6]
- Add `open workspace` support

## [1.0.3]
- Align with app updates 

## [1.0.2] 
- Fix for `drafts_search`

## [1.0.1] 

### Changes
- Improve documentation.

## [1.0.0] 

### Added
- Initial release of Drafts MCP Server

### Security
- Proper string escaping for AppleScript injection prevention
- Safe execution of user-provided content