#!/bin/bash

# Phase 4 Verification Script
# Checks that all Phase 4 components are in place

echo "🔍 Verifying Phase 4: Checkout Flow Implementation"
echo "=================================================="
echo ""

# Colors
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Check functions
check_file() {
  if [ -f "$1" ]; then
    echo -e "${GREEN}✓${NC} $1"
    return 0
  else
    echo -e "${RED}✗${NC} $1 (MISSING)"
    return 1
  fi
}

check_dir() {
  if [ -d "$1" ]; then
    echo -e "${GREEN}✓${NC} $1"
    return 0
  else
    echo -e "${RED}✗${NC} $1 (MISSING)"
    return 1
  fi
}

# Track results
PASS=0
FAIL=0

echo "📁 Checking directories..."
check_dir "src/services" && ((PASS++)) || ((FAIL++))
check_dir "src/routes" && ((PASS++)) || ((FAIL++))
check_dir "src/validators" && ((PASS++)) || ((FAIL++))
check_dir "src/utils" && ((PASS++)) || ((FAIL++))
echo ""

echo "📄 Checking Phase 4 service files..."
check_file "src/services/lemonsqueezy.ts" && ((PASS++)) || ((FAIL++))
check_file "src/services/products.ts" && ((PASS++)) || ((FAIL++))
check_file "src/services/transactions.ts" && ((PASS++)) || ((FAIL++))
echo ""

echo "🛣️  Checking Phase 4 route files..."
check_file "src/routes/checkout.ts" && ((PASS++)) || ((FAIL++))
check_file "src/routes/products.ts" && ((PASS++)) || ((FAIL++))
echo ""

echo "✅ Checking Phase 4 validator files..."
check_file "src/validators/checkout.ts" && ((PASS++)) || ((FAIL++))
echo ""

echo "📚 Checking documentation..."
check_file "PHASE4_CHECKOUT_FLOW.md" && ((PASS++)) || ((FAIL++))
check_file "PHASE4_IMPLEMENTATION_SUMMARY.md" && ((PASS++)) || ((FAIL++))
echo ""

echo "🔧 Checking configuration..."
check_file "src/config/env.ts" && ((PASS++)) || ((FAIL++))
check_file "src/db/client.ts" && ((PASS++)) || ((FAIL++))
check_file "src/utils/logger.ts" && ((PASS++)) || ((FAIL++))
echo ""

echo "=================================================="
echo "Results: $PASS passed, $FAIL failed"
echo ""

if [ $FAIL -eq 0 ]; then
  echo -e "${GREEN}🎉 All Phase 4 components are in place!${NC}"
  echo ""
  echo "Next steps:"
  echo "1. Set up environment variables"
  echo "2. Run database migrations"
  echo "3. Start the development server"
  echo "4. Test the checkout flow"
  exit 0
else
  echo -e "${RED}❌ Some components are missing${NC}"
  exit 1
fi
