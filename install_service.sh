#!/bin/bash
# Run this once on the Pi to make Blue Fish start on boot
set -e

BRANCH="claude/continue-conversation-yaFUZ"
REPO_DIR="/home/$USER/eamonnn"

# Make sure we're on the right branch
cd "$REPO_DIR"
git checkout "$BRANCH"
git pull

# Create env file for API keys if it doesn't exist
ENV_FILE="/home/$USER/.bluefish_env"
if [ ! -f "$ENV_FILE" ]; then
    touch "$ENV_FILE"
    chmod 600 "$ENV_FILE"
    echo "# Add your API keys here:" > "$ENV_FILE"
    echo "# GEMINI_API_KEY=AIza..." >> "$ENV_FILE"
    echo "# GROQ_STT_KEY=gsk_..." >> "$ENV_FILE"
    echo "Created $ENV_FILE — add your API keys there"
fi

# Copy and enable the systemd service
sed "s/fussykitten12/$USER/g" "$REPO_DIR/bluefish.service" > /tmp/bluefish.service
sudo cp /tmp/bluefish.service /etc/systemd/system/bluefish.service
sudo systemctl daemon-reload
sudo systemctl enable bluefish
sudo systemctl restart bluefish

echo ""
echo "Done! Blue Fish will now start automatically on boot."
echo "Useful commands:"
echo "  sudo systemctl status bluefish    — check if it's running"
echo "  sudo journalctl -u bluefish -f    — watch the live log"
echo "  sudo systemctl restart bluefish   — restart it"
echo "  sudo systemctl stop bluefish      — stop it"
