#!/bin/bash
# Test 2: Recipe page loads and uses the shared assets
SITE="${SITE:-https://crowdsourcedcooking.web.app}"
echo "Testing recipe page..."
HTML=$(curl -s "$SITE/recipe.html?id=test")
echo "$HTML" | grep -q "Recipe - CrowdSourced Cooking" && echo "✓ Recipe title found" || { echo "✗ Recipe title missing"; exit 1; }
echo "$HTML" | grep -q "assets/js/firebase.js" && echo "✓ Uses shared Firebase config" || { echo "✗ Shared Firebase config missing"; exit 1; }
echo "$HTML" | grep -q "</body>" && echo "✓ Recipe page ends properly" || { echo "✗ Recipe page truncated"; exit 1; }
