# TYGR Security Enterprise UI

TYGR Security is an AI-first security operations platform designed for autonomous vulnerability assessment and red-team orchestration.

## Features

- **11 Assessment Types**: External/Internal VAPT, Web/API/Mobile/Desktop pentesting, Cloud audits, Code reviews, Red team, Compliance, Threat modeling
- **14+ Security Skills**: Dynamic skill loading with AI-powered selection
- **Real-time Monitoring**: SSE streaming for live assessment execution
- **Agent-in-the-Loop**: Human approval workflow for high-risk actions
- **Finding Management**: Comprehensive vulnerability tracking with CVSS scoring
- **Report Generation**: Professional security reports with customizable templates

## Tech Stack

- **Framework**: Next.js 15 (App Router) + React 19
- **Language**: TypeScript
- **Styling**: Tailwind CSS v4
- **UI Components**: shadcn/ui
- **State Management**: Zustand
- **Data Fetching**: TanStack Query
- **Charts**: Recharts
- **Icons**: Lucide React
- **Authentication**: NextAuth.js
- **Animations**: Framer Motion

## Getting Started

### Prerequisites

- Node.js 20+
- npm or yarn
- Running CisoAI backend (Hono server)

### Installation

```bash
# Install dependencies
npm install

# Set up environment variables
cp .env.local.example .env.local
# Edit .env.local with your configuration

# Initialize shadcn/ui components
npx shadcn add button card input label

# Run development server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) to view the application.

### Environment Variables

```env
NEXT_PUBLIC_API_URL=http://localhost:3001
NEXTAUTH_URL=http://localhost:3000
NEXTAUTH_SECRET=your-secret-key
```

## Project Structure

```
cisoai-ui/
├── app/                      # Next.js App Router
│   ├── (dashboard)/          # Dashboard routes
│   ├── (auth)/               # Authentication routes
│   └── api/                  # API routes
├── components/
│   ├── ui/                   # shadcn components
│   ├── dashboard/            # Dashboard components
│   ├── assessments/          # Assessment components
│   └── layout/               # Layout components
├── lib/
│   ├── api/                  # API client
│   ├── stores/               # Zustand stores
│   ├── hooks/                # Custom hooks
│   └── utils/                # Utility functions
├── types/                    # TypeScript types
└── public/                   # Static assets
```

## Available Scripts

- `npm run dev` - Start development server
- `npm run build` - Build for production
- `npm run start` - Start production server
- `npm run lint` - Run ESLint

## Key Components

### Assessment Workflow
1. Create assessment with type selection
2. Configure target and scope
3. AI selects top 8 relevant skills
4. Generate execution plan with phases/tasks
5. Execute with real-time monitoring
6. Approve high-risk actions
7. Track findings and generate reports

### Real-time Features
- SSE streaming for live updates
- WebSocket for approval notifications
- Optimistic UI updates
- Background data synchronization

## Development Guidelines

- Use shadcn/ui components for consistency
- Follow Tailwind v4 conventions
- Implement proper error boundaries
- Add loading states for async operations
- Use TypeScript strictly
- Write tests for critical paths

## Deployment

### Vercel (Recommended)

```bash
# Install Vercel CLI
npm i -g vercel

# Deploy
vercel
```

### Docker

```bash
# Build image
docker build -t cisoai-ui .

# Run container
docker run -p 3000:3000 cisoai-ui
```

## Contributing

1. Fork the repository
2. Create feature branch (`git checkout -b feature/amazing-feature`)
3. Commit changes (`git commit -m 'Add amazing feature'`)
4. Push to branch (`git push origin feature/amazing-feature`)
5. Open Pull Request

## License

MIT License - see LICENSE file for details

## Support

For issues and questions:
- GitHub Issues: [cisoai/issues](https://github.com/cisoai/issues)
- Documentation: [docs.cisoai.com](https://docs.cisoai.com)
- Email: support@cisoai.com