#!/bin/bash
# Test 3: Add-recipe page has the paste box and the form
SITE="${SITE:-https://crowdsourcedcooking.web.app}"
echo "Testing add-recipe page..."
HTML=$(curl -s "$SITE/submit-recipe.html")
echo "$HTML" | grep -q "Add a recipe" && echo "✓ Heading found" || { echo "✗ Heading missing"; exit 1; }
echo "$HTML" | grep -q 'id="paste"' && echo "✓ Paste box found" || { echo "✗ Paste box missing"; exit 1; }
echo "$HTML" | grep -q 'id="recipe-form"' && echo "✓ Form found" || { echo "✗ Form missing"; exit 1; }
echo "$HTML" | grep -q "</body>" && echo "✓ Page ends properly" || { echo "✗ Page truncated"; exit 1; }
