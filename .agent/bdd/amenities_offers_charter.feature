Feature: Search Offers & Amenities, Bus Details Assignment, and Vacation Charter

  Scenario: Passenger searches and sees offers and most-amenity buses prioritized
    Given multiple buses run on a route with varying fares and amenities
    When a passenger searches for that route and date
    Then buses with active fare offers and the most amenities appear first by default
    And the passenger can filter results by specific amenities and offers only

  Scenario: Operator assigns a free bus to a trip directly from Bus Details
    Given an operator views the Bus Details page of an available parked bus
    When the operator clicks "Assign to trip" and submits a valid schedule for a matching approved route
    Then the trips are published for that bus without leaving the Bus Details page

  Scenario: Passenger requests a custom vacation bus charter and discusses price with vendor
    Given a signed-in passenger opens the Vacation Charter page
    When the passenger selects an operator, enters their trip details, sees the estimated total trip price, and submits a request
    Then the vendor receives the charter request in their Operator Dashboard
    When the vendor quotes a total trip price, assigns a bus, and sends a message in the discussion thread
    Then the passenger can reply in the discussion and accept the quoted total trip price
