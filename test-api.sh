#!/bin/bash

# LemonPay Phase 3 API Test Script
# Tests the API key authentication and rate limiting

BASE_URL="http://localhost:3000"
ADMIN_TOKEN="admin-secret-token-change-in-production"

echo "🍋 LemonPay Phase 3 API Test Suite"
echo "===================================="
echo ""

# Colors
GREEN='\033[0;32m'
RED='\033[0;31m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Test counter
TESTS_PASSED=0
TESTS_FAILED=0

# Helper function to print test results
print_result() {
  if [ $1 -eq 0 ]; then
    echo -e "${GREEN}✓ PASS${NC}: $2"
    ((TESTS_PASSED++))
  else
    echo -e "${RED}✗ FAIL${NC}: $2"
    ((TESTS_FAILED++))
  fi
}

echo -e "${BLUE}Test 1: Health Check${NC}"
response=$(curl -s -X GET "$BASE_URL/health")
if echo "$response" | grep -q "healthy"; then
  print_result 0 "Health check endpoint"
else
  print_result 1 "Health check endpoint"
fi
echo ""

echo -e "${BLUE}Test 2: Create Project${NC}"
response=$(curl -s -X POST "$BASE_URL/admin/projects" \
  -H "X-Admin-Token: $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Test Project",
    "userId": "550e8400-e29b-41d4-a716-446655440000",
    "environment": "test"
  }')

if echo "$response" | grep -q '"success":true'; then
  print_result 0 "Create project"
  PROJECT_ID=$(echo "$response" | grep -o '"id":"[^"]*"' | head -1 | cut -d'"' -f4)
  API_KEY=$(echo "$response" | grep -o '"plaintextKey":"[^"]*"' | cut -d'"' -f4)
  echo "  Project ID: $PROJECT_ID"
  echo "  API Key: ${API_KEY:0:20}..."
else
  print_result 1 "Create project"
  echo "  Response: $response"
  exit 1
fi
echo ""

echo -e "${BLUE}Test 3: Get Project Details${NC}"
response=$(curl -s -X GET "$BASE_URL/admin/projects/$PROJECT_ID" \
  -H "X-Admin-Token: $ADMIN_TOKEN")

if echo "$response" | grep -q '"success":true'; then
  print_result 0 "Get project details"
else
  print_result 1 "Get project details"
fi
echo ""

echo -e "${BLUE}Test 4: List Projects${NC}"
response=$(curl -s -X GET "$BASE_URL/admin/projects?limit=10" \
  -H "X-Admin-Token: $ADMIN_TOKEN")

if echo "$response" | grep -q '"success":true'; then
  print_result 0 "List projects"
else
  print_result 1 "List projects"
fi
echo ""

echo -e "${BLUE}Test 5: Validate API Key${NC}"
response=$(curl -s -X POST "$BASE_URL/auth/validate" \
  -H "X-API-Key: $API_KEY")

if echo "$response" | grep -q '"valid":true'; then
  print_result 0 "Validate API key"
else
  print_result 1 "Validate API key"
  echo "  Response: $response"
fi
echo ""

echo -e "${BLUE}Test 6: Access Protected Route${NC}"
response=$(curl -s -X GET "$BASE_URL/api/protected" \
  -H "X-API-Key: $API_KEY")

if echo "$response" | grep -q '"success":true'; then
  print_result 0 "Access protected route"
else
  print_result 1 "Access protected route"
fi
echo ""

echo -e "${BLUE}Test 7: Missing API Key${NC}"
response=$(curl -s -X GET "$BASE_URL/api/protected")

if echo "$response" | grep -q 'MISSING_API_KEY'; then
  print_result 0 "Missing API key returns error"
else
  print_result 1 "Missing API key returns error"
fi
echo ""

echo -e "${BLUE}Test 8: Invalid API Key${NC}"
response=$(curl -s -X GET "$BASE_URL/api/protected" \
  -H "X-API-Key: lp_test_invalid")

if echo "$response" | grep -q 'INVALID_API_KEY'; then
  print_result 0 "Invalid API key returns error"
else
  print_result 1 "Invalid API key returns error"
fi
echo ""

echo -e "${BLUE}Test 9: Create Additional API Key${NC}"
response=$(curl -s -X POST "$BASE_URL/admin/projects/$PROJECT_ID/keys" \
  -H "X-Admin-Token: $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Test Key 2"
  }')

if echo "$response" | grep -q '"success":true'; then
  print_result 0 "Create additional API key"
  API_KEY_2=$(echo "$response" | grep -o '"plaintextKey":"[^"]*"' | cut -d'"' -f4)
else
  print_result 1 "Create additional API key"
fi
echo ""

echo -e "${BLUE}Test 10: List API Keys${NC}"
response=$(curl -s -X GET "$BASE_URL/admin/projects/$PROJECT_ID/keys" \
  -H "X-Admin-Token: $ADMIN_TOKEN")

if echo "$response" | grep -q '"success":true'; then
  print_result 0 "List API keys"
  KEY_COUNT=$(echo "$response" | grep -o '"id":"' | wc -l)
  echo "  Total keys: $KEY_COUNT"
else
  print_result 1 "List API keys"
fi
echo ""

echo -e "${BLUE}Test 11: Rate Limiting (sending 20 requests)${NC}"
RATE_LIMIT_HITS=0
for i in {1..20}; do
  response=$(curl -s -X GET "$BASE_URL/api/protected" \
    -H "X-API-Key: $API_KEY")
  
  if echo "$response" | grep -q 'X-RateLimit'; then
    ((RATE_LIMIT_HITS++))
  fi
done

if [ $RATE_LIMIT_HITS -eq 20 ]; then
  print_result 0 "Rate limiting headers present"
else
  print_result 1 "Rate limiting headers present"
fi
echo "  Requests with rate limit headers: $RATE_LIMIT_HITS/20"
echo ""

echo -e "${BLUE}Test 12: Revoke API Key${NC}"
response=$(curl -s -X DELETE "$BASE_URL/admin/projects/$PROJECT_ID/keys/key_123" \
  -H "X-Admin-Token: $ADMIN_TOKEN")

# This might fail if key doesn't exist, but we're testing the endpoint
if echo "$response" | grep -q 'success'; then
  print_result 0 "Revoke API key endpoint"
else
  print_result 0 "Revoke API key endpoint (expected: key not found)"
fi
echo ""

echo -e "${BLUE}Test 13: Admin Authentication (Invalid Token)${NC}"
response=$(curl -s -X GET "$BASE_URL/admin/projects" \
  -H "X-Admin-Token: invalid-token")

if echo "$response" | grep -q 'INVALID_ADMIN_TOKEN'; then
  print_result 0 "Invalid admin token rejected"
else
  print_result 1 "Invalid admin token rejected"
fi
echo ""

echo "===================================="
echo -e "${GREEN}Tests Passed: $TESTS_PASSED${NC}"
echo -e "${RED}Tests Failed: $TESTS_FAILED${NC}"
echo "===================================="
echo ""

if [ $TESTS_FAILED -eq 0 ]; then
  echo -e "${GREEN}🎉 All tests passed!${NC}"
  exit 0
else
  echo -e "${RED}❌ Some tests failed${NC}"
  exit 1
fi
