# Offers and Search Specification

## Purpose

Help members find community offers and manage their own hosting and meeting
offers.

## Requirements

### Requirement: Unanswered messages on the search map

The search map SHALL distinguish offers where the signed-in viewer sent the latest message in the conversation with the offer owner.

#### Scenario: Viewer is waiting for a reply

- **WHEN** the latest message was sent by the viewer to an offer owner
- **THEN** the owner’s unselected pins appear grey and remain selectable regardless of read status

#### Scenario: Owner replies

- **WHEN** the owner replies and the map reloads offers
- **THEN** the pins return to their usual offer colours

#### Scenario: Another viewer opens the map

- **WHEN** another viewer has never messaged the same owner
- **THEN** the map shows the usual colours and discloses no conversation information about other members

### Requirement: Map search

The system SHALL let signed-in members search for offers on a map by location,
map bounds, and circle membership. The circle choices in the map search
sidebar SHALL contain only circles the signed-in member has joined.

#### Scenario: Member searches within a map area

- **WHEN** a signed-in member searches within a map area
- **THEN** the system displays matching offers in that area

#### Scenario: Member filters map results by circle

- **WHEN** a signed-in member applies a circle filter
- **THEN** the system displays offers matching that circle

#### Scenario: Member opens the circle filters

- **WHEN** a signed-in member opens the map search sidebar's circle filters
- **THEN** the sidebar lists only the member's joined circles
- **AND** the member can select all joined circles or a subset

#### Scenario: An unjoined circle is already selected

- **WHEN** a saved filter or map link selects a circle the member has not joined
- **THEN** the sidebar shows it as an active filter with a way to remove it

### Requirement: Map result navigation

The system SHALL let members open a selected offer from a map deep link and
continue using the map when no offers are available.

#### Scenario: Member opens an offer deep link

- **WHEN** a member opens a search link for an available offer
- **THEN** the system displays that offer in the search results sidebar

#### Scenario: Map area has no offers

- **WHEN** a member searches an area with no matching offers
- **THEN** the search map remains usable and explains the empty result state

### Requirement: Member search

The system SHALL let signed-in members search for other available members and
show an empty state when no members match. Suspended and shadowbanned members
are not available to regular member search.

#### Scenario: Member searches for an available member

- **WHEN** a signed-in member searches using another available member's details
- **THEN** the system displays matching member results

#### Scenario: Member searches for a restricted member

- **WHEN** a signed-in member searches using a suspended or shadowbanned
  member's details
- **THEN** the system displays a no-results state

#### Scenario: Member search has no matches

- **WHEN** a signed-in member searches with no matching members
- **THEN** the system displays a no-results state

### Requirement: Hosting offers

The system SHALL let a member create, update, list, and remove their hosting offer. A newly created offer SHALL require an explicitly selected location.

#### Scenario: Member creates or updates a hosting offer

- **WHEN** a member saves valid hosting-offer details
- **THEN** the system makes the updated hosting offer available in the member's offer list and search results

#### Scenario: Member removes a hosting offer

- **WHEN** a member removes or disables their hosting offer
- **THEN** the offer is no longer available as an active hosting offer

#### Scenario: Member creates a hosting offer without choosing a location

- **WHEN** a member completes other hosting details but has not chosen a location
- **THEN** the editor does not save the map's default coordinates as their offer location
- **AND** the server rejects a new offer at those coordinates

#### Scenario: Member cannot host and has no selected location

- **WHEN** a member selects that they cannot host while creating an offer
- **THEN** the editor explains that a location is still required before saving
- **AND** the Location tab remains available

### Requirement: Meeting offers

The system SHALL let a member create, edit, list, expire, and delete their meeting offers. A newly created offer SHALL require an explicitly selected location.

#### Scenario: Member manages a meeting offer

- **WHEN** a member creates or edits a valid meeting offer
- **THEN** the system saves the offer and displays it in the member's meeting-offer list

#### Scenario: Meeting offer reaches its expiry

- **WHEN** a meeting offer reaches its expiry conditions
- **THEN** the system no longer presents it as an active meeting offer

#### Scenario: Member creates a meeting offer without choosing a location

- **WHEN** a member completes other meeting details but has not chosen a location
- **THEN** the editor does not save the map's default coordinates as their offer location
- **AND** the server rejects a new offer at those coordinates

### Requirement: Legacy offer routes

The system SHALL direct legacy offer-parent routes to their current
equivalents.

#### Scenario: Visitor opens a legacy offer-parent route

- **WHEN** a visitor opens a supported legacy offer-parent route
- **THEN** the system redirects them to the corresponding current offer route

### Requirement: Welcome team location correction

The system SHALL let welcome team members review active offers whose actual stored location matches the map's default coordinates or lies within the nearby area. It SHALL distinguish exact and nearby matches and group offers by member.

#### Scenario: Welcome team reviews candidates

- **WHEN** a welcome team member opens the location correction queue
- **THEN** they see eligible members with uncontacted exact and nearby offers, without changing those offers or sending messages

#### Scenario: Welcome team contacts a member

- **WHEN** a welcome team member reviews a candidate and sends an editable correction message
- **THEN** the member receives one ordinary Trustroots message from that team member and the reviewed offer locations are marked contacted

#### Scenario: Send is retried

- **WHEN** the same contact request is retried or another team member acts on the same unchanged offer locations
- **THEN** no duplicate correction message is created

#### Scenario: Offer location changes

- **WHEN** a contacted offer's stored location changes while remaining in the nearby area
- **THEN** it can be reviewed again at the new location

#### Scenario: Another offer expires

- **WHEN** a member's meeting offer expires after their current offer locations were contacted
- **THEN** their unchanged active offers do not reappear in the correction queue

#### Scenario: Unauthorised access

- **WHEN** a member without the welcome team or admin role requests the queue or contact endpoint
- **THEN** access is denied

### Requirement: Discover members through indexed public profile fields

Authenticated members SHALL be able to reach member search from map search and search names, usernames, home locations, origins and short taglines using a weighted text index. Queries SHALL have bounded length, result count, pagination and execution time. Existing profile visibility and mutual blocking rules SHALL apply.

#### Scenario: Find a member by home location

- **WHEN** an authenticated member submits a home-location query of at least three characters
- **THEN** eligible matching members are returned in relevance order with a bounded result count
- **AND** cards display public location and profile context with literal matching text emphasised in bold

#### Scenario: Reach member search from the map

- **WHEN** a member follows the visible member-search link from map search
- **THEN** the member-search page opens with its search input focused

#### Scenario: Reject excessive search input

- **WHEN** a query exceeds the supported length or is not a scalar string
- **THEN** the request is rejected before a database search

#### Scenario: Return to map search from member results

- **WHEN** a member follows the map-search link from member results
- **THEN** the map-search page opens with the query supplied as its location search
- **AND** the link is also available when no members match

### Requirement: Visible map results list

The system SHALL show a list of available offers whose pins are within the current map viewport when a member opens the Results pane. The list SHALL honour the map's content filters.

#### Scenario: Open Results with visible offers

- **WHEN** a member opens Results while offer pins are visible on the map
- **THEN** the pane lists those offers with their member and offer details
- **AND** offers outside the current viewport are omitted

#### Scenario: Select a listed offer

- **WHEN** a member selects an offer from the Results list
- **THEN** the pane displays that offer's details
- **AND** the map retains its current viewport

#### Scenario: Return to results

- **WHEN** a member returns from selected offer details to Results
- **THEN** the pane shows the results for the current map viewport
- **AND** the map retains its current viewport

#### Scenario: Select a map pin

- **WHEN** a member selects an offer pin on the map
- **THEN** the pane displays that offer's details

### Requirement: Hosting editor tab links

The hosting editor SHALL support `#availability`, `#description` and `#location`.
Tab selection SHALL update the fragment and browser history navigation SHALL
restore the selected tab. Empty or unknown fragments SHALL show Availability.
Location SHALL remain accessible before the description is complete.

#### Scenario: Open the location editor directly

- **WHEN** a member opens `/offer/host#location`
- **THEN** the Location tab and hosting location editor are visible

#### Scenario: Navigate tab history

- **WHEN** a member changes tabs and uses browser Back or Forward
- **THEN** the tab matches the URL fragment without losing unsaved edits

### Requirement: Profile hosting map

Visible active hosting offers SHALL show a compact map using the shared offer
map renderer and API-supplied location. Offers without a valid location or with
status no SHALL omit the map. Existing profile visibility rules SHALL apply.

#### Scenario: View a hosting member's accommodation

- **WHEN** a member views a visible offer with status yes or maybe and a location
- **THEN** a compact map shows the offer's approximate hosting area

### Requirement: Approximate initial map viewport

The system SHALL initialise fresh search, hosting and meeting maps using an
approximate IP-derived viewport when no higher-priority location applies.
Search SHALL prefer explicit destinations over a recent saved search viewport,
then GeoIP, then the existing default. Offer editors SHALL prefer existing
offer coordinates over GeoIP, then the existing default, and SHALL NOT inherit
the saved search viewport. GeoIP SHALL only centre the viewport and SHALL NOT
select or save an offer location.

#### Scenario: Member opens a fresh search map

- **WHEN** a member opens search without an explicit destination or recent saved viewport
- **AND** an approximate location is available
- **THEN** the map starts at that approximate viewport
- **AND** no browser geolocation permission is requested

#### Scenario: Member opens an explicit destination

- **WHEN** a member opens an explicit search location, bounds or offer deep link
- **THEN** the map uses that destination regardless of saved or IP-derived locations

#### Scenario: Member edits an existing offer

- **WHEN** a member opens an offer with saved coordinates
- **THEN** the editor shows those coordinates regardless of GeoIP or search history

#### Scenario: Member creates an offer

- **WHEN** a member opens a new hosting or meeting editor and GeoIP is available
- **THEN** its initial viewport uses the approximate location without choosing a marker
- **AND** the member must explicitly select a location before saving
- **AND** initialisation, zoom-only events and programmatic moves do not select a location

#### Scenario: Member acts before lookup completes

- **WHEN** a member searches, pans, zooms or selects a location before the GeoIP response arrives
- **THEN** the response does not move the map or change the selected offer location

#### Scenario: Lookup is unavailable

- **WHEN** the database is disabled, missing or unusable, the address has no usable result, or the request fails
- **THEN** the map remains usable with its next applicable fallback

### Requirement: Recent saved search viewport

The system SHALL restore a valid saved search viewport only when it was changed
by the member less than 48 hours ago. Only deliberate member viewport changes
SHALL refresh its timestamp. Invalid or legacy untimestamped records SHALL be
treated as absent. Storage failures SHALL NOT prevent map use.

#### Scenario: Member returns within 48 hours

- **WHEN** a member returns to search without an explicit destination and has a valid recent saved viewport
- **THEN** the map restores that viewport in preference to GeoIP
- **AND** restoration alone does not refresh its timestamp

#### Scenario: Saved viewport expires or cannot be trusted

- **WHEN** a saved viewport is at least 48 hours old, future-dated, malformed or untimestamped
- **THEN** it is ignored and cleared where storage is available
- **AND** the map uses GeoIP or the existing default

#### Scenario: Storage is unavailable

- **WHEN** browser storage cannot be read or written
- **THEN** the member can still use and navigate the map

### Requirement: Local and isolated approximate location lookup

The system SHALL resolve the current authenticated request's trusted client
address using a locally provisioned database. It SHALL NOT send visitor IPs to
an external lookup service or expose visitor-specific results through shared
application settings. Responses SHALL be private and non-cacheable and SHALL
contain only an approximate viewport or a null location. Approximate coordinates
SHALL be rounded to whole degrees, with zoom no greater than 6 and widened for
the reported accuracy radius. Invalid and non-public addresses SHALL yield no
location. GeoIP results SHALL NOT be stored in member or offer records.

#### Scenario: Separate members request defaults concurrently

- **WHEN** authenticated requests from different trusted client addresses overlap
- **THEN** each response contains only its own approximate location or null
- **AND** shared settings do not retain either location
- **AND** each response carries private/no-store cache controls

#### Scenario: Client supplies an ordinary forwarding header

- **WHEN** a request supplies an untrusted forwarding header
- **THEN** it does not override the address selected by the existing client-IP helper

#### Scenario: Database is not configured

- **WHEN** the application starts without a configured GeoIP database path
- **THEN** no database is loaded and authenticated lookup returns a null location
- **AND** application startup and map use continue normally

#### Scenario: Anonymous caller requests a default

- **WHEN** an unauthenticated caller requests the default-location endpoint
- **THEN** the existing API authentication policy rejects the request

### Requirement: Explicit web device location

The web client SHALL offer an accessible “Use my location” action on map search and shared hosting/meeting location editors. It SHALL request device location only after member activation, using a one-shot request with a 15-second timeout, no cached position and default accuracy. It SHALL prevent duplicate pending requests and ignore callbacks after unmount. Coordinates SHALL be finite and within latitude/longitude bounds, including valid zero values.

#### Scenario: Member centres search on their device

- **WHEN** a member activates the action and the browser returns valid coordinates
- **THEN** search centres on those coordinates at zoom 13 in either map renderer
- **AND** clears the previous place query, bounds and offer selection while preserving search filters
- **AND** uses existing search viewport persistence without publishing a member location

#### Scenario: Member selects an offer location using their device

- **WHEN** a member successfully activates the action in a hosting or meeting editor
- **THEN** the editor selects editable coordinates through its existing location-change flow
- **AND** persists them only when the member saves, retaining existing public-location randomisation

#### Scenario: Device location fails

- **WHEN** permission is denied, location is unavailable, the request times out, coordinates are invalid or the browser does not support geolocation
- **THEN** the action presents accessible, actionable feedback and permits retry
- **AND** manual place search and map selection remain available without changing the selected location

#### Scenario: Approximate defaults arrive after explicit navigation

- **WHEN** the member activates device location while a GeoIP lookup is pending
- **THEN** delayed approximate defaults do not override subsequent device-location navigation

#### Scenario: Member has not requested location

- **WHEN** the member opens search or an offer editor without activating the action
- **THEN** the client does not request browser geolocation or start location tracking

### Requirement: Map location controls and approximate fallback

Search, shared hosting/meeting editors, and hackers and hitchhikers circle maps SHALL offer an accessible location icon over the map. Activating it SHALL request device location once and, on failure, try the existing authenticated GeoIP lookup. A successful fallback SHALL clearly announce its approximate nature and use the returned coarse zoom. Pending requests SHALL be deduplicated and stale callbacks ignored.

#### Scenario: Device permission is denied

- **WHEN** the member activates the map icon and device location fails
- **THEN** an available GeoIP result centres the map at its approximate viewport
- **AND** search preserves filters and uses existing viewport persistence
- **AND** the control announces that the location is approximate

#### Scenario: Approximate offer editor navigation

- **WHEN** an offer editor receives an approximate fallback
- **THEN** only its viewport changes, including when an existing location is selected
- **AND** the selected offer coordinates remain unchanged until explicit manual or precise device selection
- **AND** saving remains explicit

#### Scenario: Neither source is available

- **WHEN** device location fails and GeoIP yields no location
- **THEN** actionable device-location feedback and manual navigation remain available

#### Scenario: Circle map relay results arrive late

- **WHEN** a member activates location while circle markers are loading
- **THEN** subsequent relay results do not replace the chosen viewport

### Requirement: Accessible member search states

Member search SHALL present loading, successful empty and failed request states
with a clear heading and screen-specific explanation. Loading and outcome
states SHALL be announced with the platform's existing status semantics. A
failed request SHALL provide an accessible action that retries the request. A
successful empty result SHALL NOT be presented as a request failure.

#### Scenario: Member search fails

- **WHEN** a member search request fails
- **THEN** the screen explains that search is unavailable and provides a
  keyboard and screen-reader accessible retry action

### Requirement: Search connections

Web map search and member search SHALL let a signed-in member limit results to their confirmed contacts and people with a positive Experience in either direction. Pending contact requests and neutral Experiences SHALL NOT qualify on their own. A visible negative Experience in either direction SHALL exclude that member. A member's own Experiences and published incoming Experiences SHALL be considered while Experiences removed by moderation and private incoming recommendations SHALL be ignored. Existing profile and offer visibility rules SHALL still apply.

#### Scenario: Find connections with visible map offers

- **WHEN** a member enables the connections map filter
- **THEN** the map and Results pane show matching visible offers from eligible connections, including eligible meetings from members who cannot host

#### Scenario: Find connections without map offers

- **WHEN** a member enables the connections filter and searches using an eligible connection's public profile details
- **THEN** the matching connection appears regardless of their hosting status or whether they have an offer

#### Scenario: A negative Experience overrides a contact or positive Experience

- **WHEN** either member has shared a negative Experience visible to the searching member
- **THEN** that pair is excluded even if the pair has a confirmed contact or a positive Experience

#### Scenario: Clear the filter

- **WHEN** a member turns off the connections filter
- **THEN** ordinary search resumes with their other filters intact

### Requirement: Volunteering hosting option

Members SHALL be able to mark their hosting offer as welcoming volunteering help.
The option SHALL be off by default, and missing values on existing offers SHALL
mean false. Arrangements SHALL remain in the existing description, sharing the
offer's location, availability and visibility rules.

#### Scenario: Host saves the volunteering option

- **WHEN** a host enables the volunteering option and saves their offer
- **THEN** the option remains enabled when they reopen the editor
- **AND** the offer displays a volunteering label with its existing description

#### Scenario: Existing offer has no volunteering setting

- **WHEN** an existing hosting offer has no volunteering setting
- **THEN** it behaves as an ordinary hosting offer with the option disabled

#### Scenario: Update omits the volunteering setting

- **WHEN** an offer update omits the volunteering setting
- **THEN** the saved setting is preserved

### Requirement: Discover volunteering hosts

The web map SHALL show offers that match any enabled offer category and meet all other search and visibility criteria. Members SHALL be able to select Hosts, Meetings and Offers volunteering independently, with at least one enabled.

#### Scenario: Search for several offer categories

- **WHEN** a member enables Hosts, Meetings and Offers volunteering
- **THEN** otherwise eligible ordinary hosts, volunteering hosts and meeting offers appear
- **AND** an offer that matches several enabled categories appears once and contributes to each applicable viewport count

#### Scenario: Recognise offer categories on the map

- **WHEN** a member views the offer category filters
- **THEN** their indicators use the corresponding map pin colours, with a distinct shade of green for volunteering

#### Scenario: Search for volunteering hosts

- **WHEN** a member enables Offers volunteering and turns off Hosts and Meetings
- **THEN** only otherwise eligible hosting offers with volunteering enabled appear
- **AND** the filter selection persists through the existing search filter storage

#### Scenario: Host turns off volunteering

- **WHEN** a host disables the volunteering option
- **THEN** the offer no longer matches Offers volunteering
- **AND** it remains eligible for ordinary hosting search

### Requirement: Signed-in offer search allowance

The system SHALL allow 60 offer searches per member per minute by default in each API process. Browser and mobile searches SHALL share the same member allowance in that process.

#### Scenario: Member reaches the offer search allowance

- **WHEN** a member uses their search allowance across the browser or mobile API
- **THEN** additional searches return HTTP 429 with a `Retry-After` header before querying for offers
- **AND** another member on the same network can still search for offers

### Requirement: City-based host results

The system SHALL open a scrollable host list when a member selects a city. The list SHALL use the geocoded city's bounds independently of the map viewport and apply offer eligibility, member visibility and supported search filters.

#### Scenario: Select a city on any screen size

- **WHEN** a member chooses a city suggestion or submits a place search that resolves to a city on desktop or mobile
- **THEN** the member sees eligible hosting offers inside that city's search area
- **AND** the member can switch to results for the current map area

#### Scenario: City has a centre only

- **WHEN** the geocoder returns a city centre without bounds
- **THEN** results use a fixed area around that centre

#### Scenario: Compare and sort eligible hosts

- **WHEN** the member browses city results
- **THEN** each row shows the member's identity, hosting status, age if available, approximate distance from the centre, coarse activity and visible public Experience count
- **AND** results initially sort by name and can sort by recent activity or public Experience count
- **AND** the member can limit the list to hosts who can host

#### Scenario: Return from an offer

- **WHEN** the member opens a hosting offer and returns to the results
- **THEN** the city, sort, filter and loaded results remain available

### Requirement: Optional gender filter in city host results

City host results SHALL offer an optional filter for the gender members selected on their profiles.

#### Scenario: Choose or clear a gender

- **WHEN** a member selects a gender in the city host list
- **THEN** only otherwise eligible hosts whose saved gender matches appear across all pages
- **AND** returning from an offer preserves the selection
- **WHEN** the member chooses All genders or leaves the default selection in place
- **THEN** eligible hosts of every gender appear, including those who left gender blank

#### Scenario: Combine gender and activity filters

- **WHEN** a member uses the default activity window
- **THEN** city search includes eligible hosts active within six months
- **WHEN** the member clears the recent activity switch
- **THEN** city search widens the window to 24 months and honours the selected gender

### Requirement: Share web search criteria

Web map and member search SHALL reflect applied search criteria in URL query parameters and restore those criteria when a link opens.

#### Scenario: Open a filtered search link

- **WHEN** a member opens a web search link carrying a query and filter settings
- **THEN** the page applies those criteria and displays the corresponding control states

### Requirement: Consistent web search filters

Web map and member search SHALL use consistent keyboard-accessible switches and the map SHALL display subdued counts of result markers within the visible viewport.

#### Scenario: Review map counts

- **WHEN** enabled map layers have loaded
- **THEN** their filter rows show counts for the markers in the current viewport, counting results grouped in clusters individually

#### Scenario: Narrow member search

- **WHEN** a member applies availability, volunteering, activity, circle, language or connection criteria
- **THEN** member search applies those criteria before ranking and limiting discoverable results

### Requirement: Hosting editor autosave

The web hosting editor SHALL automatically persist valid changes after a short
pause. A valid offer requires a selected location and at least five characters
of description for Yes or Maybe. Opening the editor or following an
availability link SHALL leave saved availability unchanged until the member
changes it. The editor SHALL indicate pending, saved and failed changes,
support retrying a failed save, and warn before leaving with unsaved changes.
Moving the map pin SHALL count as an edit. Saving with the same precise
coordinates SHALL preserve the existing approximate public pin.

#### Scenario: Publish the first hosting offer

- **WHEN** a member supplies a valid location and the description required for their availability
- **THEN** the editor saves the offer and stays on the current section

#### Scenario: Retry a failed autosave

- **WHEN** an autosave fails
- **THEN** the editor retains the member's edits and offers a retry

### Requirement: Meetup location setup from the profile

The profile's Meet people action SHALL route members without saved hosting
coordinates to the hosting Location section and explain the next step.

#### Scenario: Continue after saving a location

- **WHEN** a member saves their first hosting location through Meet people
- **THEN** the location is saved with hosting off and the editor offers a link to meetups

### Requirement: Native maps and offer results use the same search

Android and iOS offer search SHALL allow switching between the viewport map
and textual offer results while preserving the current place and filters.
Both platforms SHALL support filtering by offer type, circle, language,
recent activity, volunteering and connections. The server SHALL continue to
apply its existing offer visibility rules.

#### Scenario: Switch between native map and results

- **GIVEN** a member has filtered offers in a selected area
- **WHEN** the member switches between map and results
- **THEN** both views show the same matching offers
- **AND** the member can open a result's offer details

### Requirement: Native search switches between the map and member search

The native search switch SHALL offer both the map and member search. Members
SHALL be able to submit a name, username, location or tagline, with optional
hosting, meetings, volunteering, connections, recent activity, circle and
language filters. The system SHALL use the member-search visibility rules.

#### Scenario: Filter member search from the map

- **GIVEN** a signed-in member is using native map search
- **WHEN** the member switches to Members and submits text with filters
- **THEN** the list shows members matching the text and filters
- **AND** the member can switch back to their map search

### Requirement: Native offer search cards show availability

Native offer result and detail cards SHALL show positive or tentative
meeting availability and whether the offer includes volunteering.

#### Scenario: A host also welcomes meetings and volunteers

- **WHEN** a member reviews an offer with hosting, meeting and volunteering availability
- **THEN** the result and detail cards show the applicable availability indicators

### Requirement: Full accommodation description

The web profile SHALL show the complete description for a visible accommodation offer on initial view, preserving paragraphs and supported rich-text formatting.

#### Scenario: View a long accommodation description

- **WHEN** a member opens the accommodation section for a visible offer with a long hosting description or a long explanation for being unavailable
- **THEN** all paragraphs are displayed in order with their supported formatting without any expansion action

### Requirement: Discover contacts of contacts on the map

The signed-in web map SHALL provide a single relationship choice for map offers
and place results. Everyone SHALL be the default and apply no relationship
filter. Connections SHALL use existing connection eligibility. Connections +
SHALL include the Connections results and offers by members who share at least
one eligible confirmed contact with the viewer.

#### Scenario: Discover an offer through a confirmed shared contact

- **WHEN** a member selects Connections +
- **THEN** the map and place results include eligible offers from connections and through confirmed shared contacts
- **AND** opening an offer discovered through a shared contact identifies that contact
- **AND** the selection retains existing offer, profile and circle visibility, active offer rules and fuzzy locations

#### Scenario: Exclude ineligible discovery paths

- **WHEN** either link is pending, a shared contact is hidden, a block exists between any pair in the path, the offer owner is the viewer, or the offer is outside the viewer's visibility
- **THEN** that path contributes neither an offer nor a shared contact

#### Scenario: A negative Experience excludes a confirmed contact

- **WHEN** a confirmed contact is excluded by the existing Connections rules because of a negative Experience
- **THEN** Connections + also excludes their offers, even if they share an eligible confirmed contact with the viewer

#### Scenario: Change the relationship filter

- **WHEN** a member chooses Everyone, Connections + or Connections
- **THEN** the map updates to the selected scope and remembers the selection

#### Scenario: Restore a legacy map link

- **WHEN** a member opens a shared map link with the former contacts-of-contacts flag
- **THEN** the map selects Connections +

### Requirement: Recommendation breakdown in city host results

City host rows SHALL show the total number of visible public Experiences received alongside the counts of positive, negative and neutral recommendations. Sorting by Experiences SHALL use the total.

#### Scenario: An Experience has no recommendation

- **WHEN** a host has received public Experiences from visible authors
- **THEN** yes, no and explicit unknown recommendations contribute to the positive, negative and neutral counts respectively
- **AND** an unanswered recommendation contributes only to the total

#### Scenario: A host has no visible public Experiences

- **WHEN** a member browses city hosts on desktop or mobile
- **THEN** the row shows zero Experiences for that host

### Requirement: Hosting offer guest capacity filter

The web search filters SHALL let members limit hosting results to offers that
can accommodate two or more guests. The filter SHALL apply to map and city
hosting results, default to off, and be retained in saved and shared searches.

#### Scenario: Member looks for a host for multiple guests

- **WHEN** a member enables the guest capacity filter
- **THEN** only hosting offers with a recorded guest capacity of at least two appear among hosting results
- **AND** meeting offers remain available through the existing map content filter

#### Scenario: Member restores or clears the capacity filter

- **WHEN** a member returns to a saved search or opens a shared search with the filter enabled
- **THEN** the filter is selected and applies to hosting results
- **AND** clearing the filter restores the usual hosting results

### Requirement: Bilingual web location suggestions

The web map search and profile location picker SHALL show the English and local place names together when the geocoder returns distinct names for the same place. Selecting a suggestion SHALL use the same selected location and value as an English-only suggestion.

#### Scenario: The place has a distinct local name

- **WHEN** a member searches for a place with distinct English and local names returned by the geocoder
- **THEN** the suggestion displays both names and the usual geographic context

#### Scenario: Only one place name is available

- **WHEN** the local and English names match or only the primary name is available
- **THEN** the suggestion displays a single place name with its usual geographic context

### Requirement: Host controls in map-area results

The web Results pane SHALL provide host sorting and filters for offers in the
current viewport without requiring a place search. Gender and Can host only
SHALL affect city host results, map-area results and map pins. Sorting SHALL
preserve which pins qualify.

#### Scenario: Find an area by moving the map

- **WHEN** a member pans or zooms and opens Results
- **THEN** the pane shows sorting by name, recent activity and public Experiences
- **AND** the member can use self-described gender, hosting availability and recent activity controls

#### Scenario: Narrow visible offers

- **WHEN** a member selects a gender
- **THEN** only offers from members with the selected profile gender appear in Results and on the map
- **WHEN** the member enables Can host only
- **THEN** only eligible offers whose hosting status is yes appear in Results and on the map
- **AND** changing filters leaves the map viewport in place

### Requirement: Meetup visibility through a UTC day

The web editor SHALL accept UTC days from today through the configured maximum, including both endpoints. New offers SHALL default to seven days ahead or the configured maximum if sooner. The editor and list SHALL show the expiry in UTC.

#### Scenario: Choosing today

- **WHEN** a member chooses today as the expiry
- **THEN** the meetup expires at 23:59:59.999 UTC today

#### Scenario: Editing another field

- **WHEN** a member edits an existing meetup whose expiry is within the allowed period without changing the expiry
- **THEN** the exact stored expiry is retained even if more than seven days away

### Requirement: Search by profile languages

Map and member search SHALL let members select all their profile languages in one action and match people who speak at least one of them.

#### Scenario: Member selects their languages

- **WHEN** a member enables the shortcut
- **THEN** their profile languages replace the current language selection without changing other filters

#### Scenario: Member edits or clears the selection

- **WHEN** a member edits the language selection manually
- **THEN** the shortcut is checked exactly when the selected languages match their profile languages in any order
- **AND** switching it off clears the language filter

#### Scenario: Profile has no languages

- **WHEN** a member has no profile languages
- **THEN** the manual picker remains available without the shortcut
