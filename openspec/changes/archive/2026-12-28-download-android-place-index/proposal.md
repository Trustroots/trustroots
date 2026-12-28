## Why

Android place search fails on devices without a geocoder. Bundling a worldwide index would exceed the release size budget.

## What Changes

Serve a versioned, compressed GeoNames city list from the Trustroots web server. Download it on the first unsuccessful system lookup, verify it, and search it locally on subsequent requests.

## Impact

Android map search and static web assets. The first fallback requires connectivity. The download contains public place data and sends no search terms or credentials.
